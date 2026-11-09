import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { verificationContactHash, verificationTransaction } from '../verification/service.ts';
import { SmtpDeliveryError, type SmtpMessage } from '../verification/smtp.ts';
import { renderTemplate, stageLabels, type LeadStage } from './contracts.ts';
import { manualMessageText } from './channels.ts';
import { localReminderTime, readReminderSettings, type ReminderSettings } from './reminder-policy.ts';
import { CrmError } from './primitives.ts';

export interface SmartReminderAdapter { readonly channel: 'email' | 'whatsapp'; send(message: SmtpMessage): Promise<void> }
export const unavailableReminderWhatsAppAdapter: SmartReminderAdapter = { channel: 'whatsapp', async send() { throw new SmtpDeliveryError('NOT_ACCEPTED'); } };
type Job = { id: string; member_id: string; preference_id: string; activity_day: string; settings_id: string; attempts: number; lease_token: string };
type Credential = { email: string; credential_version: string; enabled: boolean; contact_verification_ref: string };
type Task = { id: string; lead_id: string; name: string; stage: LeadStage; body: string | null; image_url: string | null; video_url: string | null; link_url: string | null; permitted: boolean };
async function audit(db: PoolClient, job: Job, event: string, code: string, count = 0) {
  await db.query('INSERT INTO crm_reminder_audit(delivery_id,attempt,event,code,detail_count) VALUES($1,$2,$3,$4,$5)', [job.id, job.attempts, event, code, count]);
}
export function renderSmartReminder(policy: ReminderSettings, member: { code: string; name: string }, tasks: Task[], dashboard: string) {
  // Missing permission/content or unresolved placeholders means no personal details leave CRM.
  const complete = tasks.every(t => t.permitted && t.name.trim() && t.body?.trim() && !/\{[^{}]+\}/.test(t.body.replace(/\{(nama_prospek|nama_sponsor|referral)\}/g, '')));
  const fallback = { subject: 'Pengingat CRM HepiPro', text: `Ada aktivitas CRM yang perlu ditinjau. Buka dashboard Anda: ${dashboard}`, count: 0 };
  if (!complete) return fallback;
  const activities = tasks.map((task, index) => `${index + 1}. ${task.name}\nAlasan: jadwal tindak lanjut tahap ${stageLabels[task.stage]} sudah jatuh tempo.\nSaran pesan (tinjau izin sebelum kirim manual):\n${manualMessageText({
    text: renderTemplate(task.body!, member.code, task.name, member.name), imageUrl: task.image_url, videoUrl: task.video_url, linkUrl: task.link_url,
  })}`).join('\n\n');
  const values: Record<string, string> = { member: member.code, dashboard, activities };
  const text = policy.body.replace(/\{(member|dashboard|activities)\}/g, (_, key: string) => values[key]);
  return Buffer.byteLength(text) > 24000 ? fallback : { subject: policy.subject, text, count: tasks.length };
}
export function createSmartReminders(options: { pool: Pool; fingerprintSecret: string; origin: string; email: SmartReminderAdapter }) {
  const { pool, fingerprintSecret, email } = options;
  let origin: URL; try { origin = new URL(options.origin); if (origin.origin !== options.origin || origin.protocol !== 'https:') throw new Error(); } catch { throw new CrmError('UNAVAILABLE'); }
  if (Buffer.byteLength(fingerprintSecret) < 32 || email.channel !== 'email') throw new CrmError('UNAVAILABLE');
  async function claim(member: string, policy: ReminderSettings, day: string): Promise<Job | null> {
    return verificationTransaction(pool, async db => {
      if (!(await db.query<{ acquired: boolean }>('SELECT pg_try_advisory_xact_lock(hashtextextended($1,0)) AS acquired', [`crm-reminder-member:${member}`])).rows[0].acquired) return null;
      if ((await db.query(`SELECT id FROM crm_reminder_deliveries WHERE member_id=$1 AND state IN ('SENT','SENDING','UNKNOWN')
        AND last_attempt_at>clock_timestamp()-interval '24 hours' LIMIT 1`, [member])).rowCount) return null;
      await db.query(`INSERT INTO crm_reminder_deliveries(id,member_id,activity_day,settings_id,preference_id)
        SELECT $1,$2,$3,$4,p.id FROM (SELECT id,enabled FROM crm_reminder_preferences WHERE member_id=$2 ORDER BY version DESC LIMIT 1) p WHERE p.enabled
        ON CONFLICT(member_id,activity_day) DO NOTHING`, [randomUUID(), member, day, policy.id]);
      const token = randomUUID();
      const row = (await db.query<Job>(`UPDATE crm_reminder_deliveries SET state='SENDING',attempts=attempts+1,lease_token=$3,
        lease_expires_at=clock_timestamp()+interval '60 seconds' WHERE member_id=$1 AND activity_day=$2 AND settings_id=$4
        AND state='PENDING' AND attempts<3 AND next_attempt_at<=clock_timestamp() RETURNING *,activity_day::text`, [member, day, token, policy.id])).rows[0];
      if (!row) return null;
      await audit(db, row, 'STARTED', 'ATTEMPT'); return row;
    });
  }
  async function prepare(db: PoolClient, job: Job) {
    await db.query("SELECT pg_advisory_xact_lock_shared(hashtextextended('crm-reminder-settings',0))");
    await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [`crm-reminder-member:${job.member_id}`]);
    const credential = (await db.query<Credential>('SELECT email,credential_version,enabled,contact_verification_ref FROM login_credentials WHERE member_id=$1 FOR SHARE', [job.member_id])).rows[0];
    const member = (await db.query<{ member_code: string; status: string }>('SELECT member_code,status FROM members WHERE id=$1 FOR SHARE', [job.member_id])).rows[0];
    const preference = (await db.query<{ id: string; enabled: boolean; credential_version: string; email_hash: Buffer }>('SELECT * FROM crm_reminder_preferences WHERE member_id=$1 ORDER BY version DESC LIMIT 1', [job.member_id])).rows[0];
    const policy = await readReminderSettings(db);
    const jobRow = await db.query("SELECT id FROM crm_reminder_deliveries WHERE id=$1 AND state='SENDING' AND lease_token=$2 FOR UPDATE", [job.id, job.lease_token]);
    if (!jobRow.rowCount || !policy?.enabled || policy.id !== job.settings_id || !credential?.enabled || !credential.contact_verification_ref.trim()
      || member?.status !== 'Aktif' || !preference?.enabled || preference.id !== job.preference_id || preference.credential_version !== credential.credential_version
      || !preference.email_hash.equals(verificationContactHash(fingerprintSecret, 'email', credential.email))) return null;
    const local = localReminderTime(new Date(), policy);
    if (!local.allowed || local.day !== job.activity_day) return null;
    // Lock first, then query eligibility using a fresh snapshot after any opt-out/stage transaction commits.
    const locked = (await db.query<{ id: string }>(`SELECT l.id FROM crm_leads l WHERE l.owner_member_id=$1 AND l.id IN(
      SELECT f.lead_id FROM crm_followups f WHERE f.owner_member_id=$1 AND f.status='PENDING' AND f.due_at<=clock_timestamp() AND crm_task_unblocked(f.id))
      ORDER BY l.id LIMIT 10 FOR SHARE`, [job.member_id])).rows.map(l => l.id);
    const tasks = (await db.query<Task>(`SELECT DISTINCT ON(l.id) f.id,l.id AS lead_id,l.name,l.stage,coalesce(s.material_body,t.body) AS body,
      s.image_url,s.video_url,s.link_url,EXISTS(SELECT 1 FROM crm_capture_receipts receipt WHERE receipt.lead_id=l.id) AS permitted
      FROM crm_leads l JOIN crm_followups f ON f.lead_id=l.id AND f.owner_member_id=l.owner_member_id
      LEFT JOIN crm_workflow_steps s ON s.id=f.workflow_step_id LEFT JOIN crm_message_templates t ON t.id=s.template_id
      WHERE l.owner_member_id=$1 AND l.id=ANY($2::bigint[]) AND l.stage<>'REGISTERED' AND f.status='PENDING' AND f.due_at<=clock_timestamp()
      AND crm_task_unblocked(f.id) ORDER BY l.id,f.due_at,f.id LIMIT 10`, [job.member_id, locked])).rows;
    if (!tasks.length) return null;
    const name = (await db.query<{ name: string }>(`SELECT s.recipient_name AS name FROM registrations r JOIN order_shipments s ON s.order_id=r.order_id WHERE r.member_id=$1 LIMIT 1`, [job.member_id])).rows[0]?.name ?? member.member_code;
    return { destination: credential.email, policy, ...renderSmartReminder(policy, { code: member.member_code, name }, tasks, origin.origin + '/dashboard/crm') };
  }
  async function finish(db: PoolClient, job: Job, state: string) {
    return db.query(`UPDATE crm_reminder_deliveries SET state=$3,lease_token=NULL,lease_expires_at=NULL,
      next_attempt_at=clock_timestamp()+make_interval(mins=>$4) WHERE id=$1 AND state='SENDING' AND lease_token=$2`,
    [job.id, job.lease_token, state, Math.min(60, 15 * 2 ** (job.attempts - 1))]);
  }
  async function send(job: Job) {
    let invoked = false;
    try {
      return await verificationTransaction(pool, async db => {
        const message = await prepare(db, job);
        if (!message) { await finish(db, job, 'SKIPPED'); await audit(db, job, 'SKIPPED', 'INELIGIBLE'); return 'skipped' as const; }
        const signal = AbortSignal.timeout(15000);
        invoked = true;
        await Promise.race([email.send({ destination: message.destination, subject: message.subject, text: message.text, messageId: job.id, signal,
          async beforeData() { const local = localReminderTime(new Date(), message.policy); if (!local.allowed || local.day !== job.activity_day) throw new SmtpDeliveryError('NOT_ACCEPTED'); } }),
          new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(new SmtpDeliveryError('UNKNOWN')), { once: true }))]);
        await finish(db, job, 'SENT'); await audit(db, job, 'ACCEPTED', 'SMTP_ACCEPTED', message.count); return 'sent' as const;
      });
    } catch (error) {
      const retry = !invoked || error instanceof SmtpDeliveryError && error.outcome === 'NOT_ACCEPTED';
      await verificationTransaction(pool, async db => {
        const changed = await finish(db, job, retry ? job.attempts < 3 ? 'PENDING' : 'SKIPPED' : 'UNKNOWN');
        if (changed.rowCount) await audit(db, job, retry ? 'NOT_ACCEPTED' : 'UNKNOWN', retry ? 'SMTP_NOT_ACCEPTED' : 'DELIVERY_UNCERTAIN');
      });
      return retry ? 'retried' as const : 'unknown' as const;
    }
  }
  return {
    // Explicit internal worker only; no public dispatch endpoint and no cron/service installed.
    async dispatch(limit = 10) {
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 25) throw new CrmError('INVALID_INPUT');
      const result = { sent: 0, retried: 0, skipped: 0, unknown: 0 };
      await verificationTransaction(pool, async db => {
        const expired = (await db.query<Job>(`WITH expired AS(SELECT id FROM crm_reminder_deliveries
          WHERE state='SENDING' AND lease_expires_at<=clock_timestamp() ORDER BY lease_expires_at,id LIMIT 25 FOR UPDATE SKIP LOCKED)
          UPDATE crm_reminder_deliveries d SET state='UNKNOWN',lease_token=NULL,lease_expires_at=NULL
          FROM expired e WHERE d.id=e.id RETURNING d.*`)).rows;
        for (const job of expired) { await audit(db, job, 'UNKNOWN', 'EXPIRED_ATTEMPT'); result.unknown++; }
      });
      const client = await pool.connect(); let policy: ReminderSettings | null;
      try { policy = await readReminderSettings(client); } finally { client.release(); }
      if (!policy?.enabled) return result;
      const local = localReminderTime(new Date(), policy); if (!local.allowed) return result;
      const members = (await pool.query<{ member_id: string }>(`SELECT p.member_id FROM crm_reminder_preferences p JOIN members m ON m.id=p.member_id
        WHERE p.enabled AND m.status='Aktif' AND NOT EXISTS(SELECT 1 FROM crm_reminder_preferences newer WHERE newer.member_id=p.member_id AND newer.version>p.version)
        AND NOT EXISTS(SELECT 1 FROM crm_reminder_deliveries d WHERE d.member_id=p.member_id AND
          (d.activity_day=$1 AND (d.state<>'PENDING' OR d.next_attempt_at>clock_timestamp() OR d.settings_id<>$2)
          OR d.state IN ('SENT','SENDING','UNKNOWN') AND d.last_attempt_at>clock_timestamp()-interval '24 hours'))
        ORDER BY p.member_id LIMIT $3`, [local.day, policy.id, limit])).rows;
      for (const member of members) { const job = await claim(member.member_id, policy, local.day); if (job) result[await send(job)]++; }
      return result;
    },
  };
}
