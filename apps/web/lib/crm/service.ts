import type { PoolClient } from 'pg';
import type { createLoginService } from '../auth/service.ts';
import { LoginError } from '../auth/primitives.ts';
import { lockActiveMember } from '../member-api/status.ts';
import { validId } from '../vouchers/purchase-primitives.ts';
import { verificationContactHash } from '../verification/service.ts';
import { stages, templateKinds, contactResponses, type ContactResponse, type LeadStage, type TemplateKind, type SupportKind, referralLink } from './contracts.ts';
import { CrmError, email, positiveVersion, shape, text } from './primitives.ts';
import { crmCommand } from './command.ts';
import { reminderPreference, saveReminderPreference } from './reminder-policy.ts';
import { readAutomation, saveWorkflow, syncMemberAutomation } from './automation.ts';

type Auth = Pick<ReturnType<typeof createLoginService>, 'withSession'>;
export type CrmMaterial = { id: string; stage: LeadStage; title: string; body: string; support_kind: SupportKind; image_url: string | null; video_url: string | null; link_url: string | null };
export type Lead = {
  id: string; name: string; email: string; source: 'MANUAL' | 'REFERRAL'; stage: LeadStage;
  version: number; created_at: string; updated_at: string; member_code: string | null; requested_contact: boolean;
  stopped: string | null;
};
type Followup = { stage: LeadStage; id: string; lead_id: string; name: string; title: string; due_at: string; status: 'PENDING' | 'DONE' | 'CANCELLED'; due: boolean };
type PlannedFollowup = Omit<Followup, 'name' | 'stage'> & { automation_kind: string | null; position: number | null; template_body: string | null; can_complete: boolean;
  image_url: string | null; video_url: string | null; link_url: string | null };
type Activity = { id: string; kind: string; note: string; from_stage: LeadStage | null; to_stage: LeadStage | null; occurred_at: string };
type Template = { id: string; kind: TemplateKind; title: string; body: string; version: number };
const leadColumns = `l.id,l.name,l.email,l.source,l.stage,l.version,l.created_at::text,l.updated_at::text,m.member_code,
  EXISTS(SELECT 1 FROM crm_capture_receipts c WHERE c.lead_id=l.id) AS requested_contact,
  (SELECT reason FROM crm_contact_stops WHERE lead_id=l.id) AS stopped`;
const leadJoins = `LEFT JOIN registrations r ON r.id=l.registration_id LEFT JOIN members m ON m.id=r.member_id`;
function id(value: unknown): string { if (!validId(value)) throw new CrmError('INVALID_INPUT'); return value; }
async function active(db: PoolClient, memberId: string) {
  if (!await lockActiveMember(db, memberId)) throw new LoginError('FORBIDDEN');
}
async function ownLead(db: PoolClient, leadId: unknown, owner: string) {
  const row = (await db.query<{ id: string; stage: LeadStage; version: number; stopped: string | null }>(
    'SELECT id,stage,version,(SELECT reason FROM crm_contact_stops WHERE lead_id=crm_leads.id) AS stopped FROM crm_leads WHERE id=$1 AND owner_member_id=$2 FOR UPDATE', [id(leadId), owner])).rows[0];
  if (!row) throw new CrmError('NOT_FOUND');
  return row;
}

export function createMemberCrm(auth: Auth, fingerprintSecret: string) {
  if (Buffer.byteLength(fingerprintSecret) < 32) throw new CrmError('UNAVAILABLE');
  return {
    async read(cookie: string | null, filter: { afterId?: string; stage?: string } = {}) {
      if (filter.afterId !== undefined) id(filter.afterId);
      if (filter.stage !== undefined && !stages.includes(filter.stage as LeadStage)) throw new CrmError('INVALID_INPUT');
      return auth.withSession(cookie, async (db, actor) => {
        await active(db, actor.memberId);
        await syncMemberAutomation(db, actor.memberId);
        const profile = (await db.query<{ member_code: string; name: string | null }>(`SELECT m.member_code,
          (SELECT s.recipient_name FROM registrations r JOIN order_shipments s ON s.order_id=r.order_id WHERE r.member_id=m.id LIMIT 1) AS name
          FROM members m WHERE m.id=$1`, [actor.memberId])).rows[0];
        const counts = Object.fromEntries(stages.map(stage => [stage, '0'])) as Record<LeadStage, string>;
        for (const row of (await db.query<{ stage: LeadStage; total: string }>('SELECT stage,count(*)::text AS total FROM crm_leads WHERE owner_member_id=$1 GROUP BY stage', [actor.memberId])).rows) counts[row.stage] = row.total;
        const leads = (await db.query<Lead>(`SELECT ${leadColumns} FROM crm_leads l ${leadJoins}
          WHERE l.owner_member_id=$1 AND ($2::bigint IS NULL OR l.id<$2) AND ($3::text IS NULL OR l.stage=$3)
          ORDER BY l.id DESC LIMIT 26`, [actor.memberId, filter.afterId ?? null, filter.stage ?? null])).rows;
        const reminders = (await db.query<Followup>(`SELECT * FROM (SELECT DISTINCT ON(f.lead_id) f.id,f.lead_id,l.name,l.stage,f.title,f.due_at::text,f.status,true AS due
          FROM crm_followups f JOIN crm_leads l ON l.id=f.lead_id WHERE f.owner_member_id=$1 AND f.status='PENDING' AND crm_task_unblocked(f.id)
          AND f.due_at<=clock_timestamp() ORDER BY f.lead_id,f.due_at,f.id) today ORDER BY due_at,id LIMIT 25`, [actor.memberId])).rows;
        const due = (await db.query<{ total: string }>(`SELECT count(DISTINCT lead_id)::text AS total FROM crm_followups f
          WHERE owner_member_id=$1 AND status='PENDING' AND due_at<=clock_timestamp() AND crm_task_unblocked(f.id)`, [actor.memberId])).rows[0].total;
        const templates = (await db.query<Template>(`SELECT DISTINCT ON(kind) id,kind,title,body,version
          FROM crm_message_templates WHERE owner_member_id=$1 ORDER BY kind,version DESC`, [actor.memberId])).rows;
        const materials = (await db.query<CrmMaterial>(`SELECT s.id,p.stage,s.title,s.material_body AS body,s.support_kind,s.image_url,s.video_url,s.link_url
          FROM (SELECT DISTINCT ON(stage) * FROM crm_daily_programs ORDER BY stage,version DESC) p
          JOIN crm_workflow_versions w ON w.id=p.workflow_id AND w.enabled
          JOIN crm_workflow_steps s ON s.workflow_id=w.id ORDER BY p.stage,s.position LIMIT 120`)).rows;
        return { materials, memberCode: profile.member_code, sponsorName: profile.name ?? profile.member_code, referral: referralLink(profile.member_code), counts, due, reminders, templates, automation: await readAutomation(db, actor.memberId),
          reminderPreference: await reminderPreference(db, actor.memberId, fingerprintSecret),
          leads: leads.slice(0, 25), nextAfterId: leads.length > 25 ? leads[24].id : null };
      });
    },
    async detail(cookie: string | null, leadId: string) {
      id(leadId);
      return auth.withSession(cookie, async (db, actor) => {
        await active(db, actor.memberId);
        const lead = (await db.query<Lead>(`SELECT ${leadColumns} FROM crm_leads l ${leadJoins} WHERE l.id=$1 AND l.owner_member_id=$2`, [leadId, actor.memberId])).rows[0];
        if (!lead) throw new CrmError('NOT_FOUND');
        const activities = (await db.query<Activity>(`SELECT id,kind,note,from_stage,to_stage,occurred_at::text FROM crm_activities
          WHERE lead_id=$1 AND owner_member_id=$2 ORDER BY id DESC LIMIT 30`, [leadId, actor.memberId])).rows;
        const followups = (await db.query<PlannedFollowup>(`SELECT f.id,f.lead_id,f.title,f.due_at::text,f.status,f.due_at<=clock_timestamp() AS due,
          s.kind AS automation_kind,s.position,coalesce(s.material_body,t.body) AS template_body,s.image_url,s.video_url,s.link_url,
          (f.due_at<=clock_timestamp() AND crm_task_unblocked(f.id)) AS can_complete
          FROM crm_followups f LEFT JOIN crm_workflow_steps s ON s.id=f.workflow_step_id LEFT JOIN crm_message_templates t ON t.id=s.template_id
          WHERE f.lead_id=$1 AND f.owner_member_id=$2 ORDER BY f.id DESC LIMIT 30`, [leadId, actor.memberId])).rows;
        return { lead, activities, followups };
      });
    },
    async write(cookie: string | null, value: Record<string, unknown>) {
      return auth.withSession(cookie, async (db, actor) => {
        await active(db, actor.memberId);
        return crmCommand(db, actor.memberId, value, () => mutate(db, actor.memberId, value, fingerprintSecret));
      });
    },
  };
}

async function mutate(db: PoolClient, owner: string, value: Record<string, unknown>, secret: string): Promise<{ id: string }> {
  const base = ['action', 'idempotencyKey'];
  if (value.action === 'reminderPreference') return saveReminderPreference(db, owner, value, secret);
  if (value.action === 'workflow') return saveWorkflow(db, owner, value);
  if (value.action === 'create') {
    shape(value, [...base, 'name', 'email']);
    const name = text(value.name, 200), contact = email(value.email), hash = verificationContactHash(secret, 'email', contact);
    const lead = (await db.query<{ id: string }>(`INSERT INTO crm_leads(owner_member_id,source,name,email,email_hash)
      VALUES($1,'MANUAL',$2,$3,$4) ON CONFLICT(owner_member_id,email_hash) DO NOTHING RETURNING id`, [owner, name, contact, hash])).rows[0];
    if (!lead) throw new CrmError('CONFLICT');
    return lead;
  }
  if (value.action === 'template') {
    shape(value, [...base, 'kind', 'title', 'body']);
    if (!templateKinds.includes(value.kind as TemplateKind)) throw new CrmError('INVALID_INPUT');
    const title = text(value.title, 200), body = text(value.body, 4000);
    await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [`crm-template:${owner}:${value.kind}`]);
    return (await db.query<{ id: string }>(`INSERT INTO crm_message_templates(owner_member_id,kind,title,body,version)
      SELECT $1,$2,$3,$4,coalesce(max(version),0)+1 FROM crm_message_templates WHERE owner_member_id=$1 AND kind=$2 RETURNING id`, [owner, value.kind, title, body])).rows[0];
  }
  const lead = await ownLead(db, value.leadId, owner);
  if (value.action === 'response') {
    shape(value, [...base, 'leadId', 'response', 'expectedVersion']);
    if (!contactResponses.includes(value.response as ContactResponse) || lead.stage === 'REGISTERED' || lead.stopped) throw new CrmError('INVALID_INPUT');
    if (positiveVersion(value.expectedVersion) !== lead.version) throw new CrmError('CONFLICT');
    if (value.response === 'REJECTED' || value.response === 'OPT_OUT') {
      await db.query('INSERT INTO crm_contact_stops(lead_id,owner_member_id,reason) VALUES($1,$2,$3)', [lead.id, owner, value.response]);
    } else {
      if (value.response !== lead.stage) await db.query('UPDATE crm_leads SET stage=$2 WHERE id=$1 AND owner_member_id=$3', [lead.id, value.response, owner]);
      await db.query("INSERT INTO crm_activities(lead_id,owner_member_id,kind,note) VALUES($1,$2,'NOTE',$3)", [lead.id, owner, `Respons dicatat member: ${value.response}. Bukan bukti pesan terkirim.`]);
    }
    return { id: lead.id };
  }
  if (lead.stopped && value.action !== 'note') throw new CrmError('CONFLICT');
  if (value.action === 'stage') {
    shape(value, [...base, 'leadId', 'stage', 'expectedVersion']);
    if (!stages.includes(value.stage as LeadStage) || value.stage === 'REGISTERED' || lead.stage === 'REGISTERED') throw new CrmError('INVALID_INPUT');
    if (positiveVersion(value.expectedVersion) !== lead.version) throw new CrmError('CONFLICT');
    if (value.stage !== lead.stage) await db.query('UPDATE crm_leads SET stage=$2 WHERE id=$1 AND owner_member_id=$3', [lead.id, value.stage, owner]);
    return { id: lead.id };
  }
  if (value.action === 'note') {
    shape(value, [...base, 'leadId', 'note']);
    return (await db.query<{ id: string }>(`INSERT INTO crm_activities(lead_id,owner_member_id,kind,note) VALUES($1,$2,'NOTE',$3) RETURNING id`, [lead.id, owner, text(value.note, 2000)])).rows[0];
  }
  if (value.action === 'schedule') {
    shape(value, [...base, 'leadId', 'title', 'dueAt']);
    const dueAt = text(value.dueAt, 40), title = text(value.title, 200);
    if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(dueAt) || !Number.isFinite(Date.parse(dueAt)) || new Date(dueAt).toISOString() !== dueAt || lead.stage === 'REGISTERED') throw new CrmError('INVALID_INPUT');
    return (await db.query<{ id: string }>(`INSERT INTO crm_followups(lead_id,owner_member_id,title,due_at) VALUES($1,$2,$3,$4) RETURNING id`, [lead.id, owner, title, dueAt])).rows[0];
  }
  if (value.action === 'followup') {
    shape(value, [...base, 'leadId', 'followupId', 'status']);
    if (!['DONE', 'CANCELLED'].includes(String(value.status))) throw new CrmError('INVALID_INPUT');
    if (value.status === 'DONE') {
      const ready = await db.query(`SELECT id FROM crm_followups f WHERE id=$1 AND owner_member_id=$2 AND lead_id=$3
        AND status='PENDING' AND due_at<=clock_timestamp() AND crm_task_unblocked(f.id)`, [id(value.followupId), owner, lead.id]);
      if (!ready.rowCount) throw new CrmError('CONFLICT');
    }
    const changed = (await db.query<{ id: string }>(`UPDATE crm_followups SET status=$1
      WHERE id=$2 AND owner_member_id=$3 AND lead_id=$4 AND status='PENDING' RETURNING id`, [value.status, id(value.followupId), owner, lead.id])).rows[0];
    if (!changed) throw new CrmError('CONFLICT');
    return changed;
  }
  throw new CrmError('INVALID_INPUT');
}
export type CrmView = Awaited<ReturnType<ReturnType<typeof createMemberCrm>['read']>>;
export type CrmDetail = Awaited<ReturnType<ReturnType<typeof createMemberCrm>['detail']>>;
