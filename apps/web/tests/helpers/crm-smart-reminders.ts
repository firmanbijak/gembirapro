import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { TestContext } from 'node:test';
import type pg from 'pg';
import type { createLoginService } from '../../lib/auth/service.ts';
import { SESSION_COOKIE } from '../../lib/auth/primitives.ts';
import type { createMemberCrm } from '../../lib/crm/service.ts';
import type { createReferralCapture } from '../../lib/crm/capture.ts';
import { createCrmPrograms } from '../../lib/crm/programs.ts';
import { createSmartReminders, type SmartReminderAdapter } from '../../lib/crm/reminders.ts';
import { SmtpDeliveryError, type SmtpMessage } from '../../lib/verification/smtp.ts';

type Actor = { id: string; code: string; cookie: string };
export async function testSmartReminders(t: TestContext, input: { admin: pg.Client; pool: pg.Pool; auth: ReturnType<typeof createLoginService>;
  service: ReturnType<typeof createMemberCrm>; capture: ReturnType<typeof createReferralCapture>; fingerprintSecret: string; other: Actor; sa: Actor;
  messages: { code: string; destination: string; challengeId: string }[] }) {
  const { admin, pool, auth, service, capture, fingerprintSecret, other, sa, messages } = input;
  const programs = createCrmPrograms(auth), sent: SmtpMessage[] = [];
  const email: SmartReminderAdapter = { channel: 'email', async send(message) { await message.beforeData?.(); sent.push(message); } };
  const make = (adapter = email) => createSmartReminders({ pool, origin: 'https://hepipro.test', fingerprintSecret, email: adapter });
  const write = (actor: Actor, value: Record<string, unknown>) => service.write(actor.cookie, { ...value, idempotencyKey: randomUUID() });
  const minute = new Date().getUTCHours() * 60 + new Date().getUTCMinutes();
  const quiet = (minute + 60) % 1440 || 1;
  const settings = { action: 'reminderSettings', enabled: true, timeZone: 'UTC', sendMinute: 0, quietStart: quiet, quietEnd: (quiet + 1) % 1440,
    subject: 'HepiPro - Test-only reminder', body: '{member}\n{activities}\n{dashboard}', reason: 'Synthetic reminder configuration', expectedVersion: (await programs.read(sa.cookie)).reminderSettings?.version ?? null, idempotencyKey: randomUUID() };
  let sequence = 0;
  async function actor() {
    const member = (await admin.query("INSERT INTO members(status) VALUES('Aktif') RETURNING id,member_code AS code")).rows[0];
    const email = `smart-${++sequence}@example.test`;
    // Fixture copies an existing synthetic password hash, then authenticates with the real login service.
    await admin.query(`INSERT INTO login_credentials(member_id,email,password_hash,contact_verification_ref,enabled)
      SELECT $1,$2,password_hash,'isolated-verified-contact',true FROM login_credentials WHERE member_id=$3`, [member.id, email, other.id]);
    const login = await auth.login({ email, password: 'synthetic-crm-test-password' }, null);
    return { ...member, email, cookie: `${SESSION_COOKIE}=${login.cookie.value}` } as Actor & { email: string };
  }
  async function task(owner: Actor, personal = false) {
    let id: string;
    const contact = `smart-lead-${randomUUID()}@example.test`;
    if (personal) {
      const token = await capture.start({ ref: owner.code, name: 'Synthetic verified prospect', email: contact, privacyVersion: 'crm-test-privacy-v1', requestContact: true });
      await capture.verify(token, messages.findLast(m => m.destination === contact)!.code);
      id = (await service.read(owner.cookie)).leads.find(l => l.email === contact)!.id;
    } else id = (await write(owner, { action: 'create', name: 'Private manual prospect', email: contact })).id;
    if (!(await service.detail(owner.cookie, id)).followups.length) await write(owner, { action: 'schedule', leadId: id, title: 'Synthetic due task', dueAt: new Date().toISOString() });
    return id;
  }
  async function optin(owner: Actor) { await write(owner, { action: 'reminderPreference', enabled: true }); }
  async function only(owner: Actor) {
    // Previous test accounts explicitly withdraw permission; there are no production contacts in this schema.
    for (const saved of enabledActors) if (saved.id !== owner.id) await write(saved, { action: 'reminderPreference', enabled: false });
    enabledActors.length = 0; enabledActors.push(owner); await optin(owner);
  }
  const enabledActors: Actor[] = [];
  await t.test('smart reminder settings require real Superadmin MFA, versioning and explicit member permission', async () => {
    await assert.rejects(programs.write(other.cookie, settings));
    const results = await Promise.all([programs.write(sa.cookie, settings), programs.write(sa.cookie, settings)]);
    assert.equal(results[0].id, results[1].id); assert.equal(results.filter(r => r.replayed).length, 1);
    assert.equal((await service.read(other.cookie)).reminderPreference.enabled, false);
    await assert.rejects(write(other, { action: 'reminderPreference', enabled: true, destination: 'wrong@example.test' }));
    await assert.rejects(admin.query('UPDATE crm_reminder_settings SET enabled=false'));
    assert.equal((await programs.read(sa.cookie)).reminderSettings!.version, (settings.expectedVersion ?? 0) + 1);
  });
  // Make daily tasks due immediately only in this disposable schema, preserving the real eligibility guards.
  const dueDefinition = (await admin.query("SELECT pg_get_functiondef('crm_step_due(timestamptz,integer,integer)'::regprocedure) AS sql")).rows[0].sql;
  await admin.query('CREATE OR REPLACE FUNCTION crm_step_due(started timestamptz, delay integer, minute_utc integer) RETURNS timestamptz LANGUAGE sql IMMUTABLE AS $$ SELECT started $$');
  const head = (await programs.read(sa.cookie)).programs.find(p => p.stage === 'PROSPECT')!;
  await programs.write(sa.cookie, { action: 'program', stage: 'PROSPECT', expectedVersion: head.version, enabled: true, minuteUtc: 0,
    steps: [{ title: 'Synthetic smart follow-up', body: 'Halo {nama_prospek}, saya {nama_sponsor}. {referral}', gapDays: 0, imageUrl: null, videoUrl: null, linkUrl: null }],
    reason: 'Synthetic test only', idempotencyKey: randomUUID() });
  try {
    await t.test('verified member receives one personal summary; concurrent workers and retries cannot duplicate it', async () => {
      const recipient = await actor(); await task(recipient, true);
      assert.equal((await make().dispatch()).sent, 0, 'No opt-in, no email');
      await only(recipient);
      const results = await Promise.all([make().dispatch(), make().dispatch()]);
      assert.equal(results.reduce((n, r) => n + r.sent, 0), 1); assert.equal(sent.length, 1);
      assert.equal(sent[0].destination, recipient.email); assert.ok(sent[0].text.includes('Synthetic verified prospect'));
      assert.ok(sent[0].text.includes(`saya ${recipient.code}`)); assert.ok(!sent[0].text.includes('candidate@example.test'));
      assert.equal((await make().dispatch()).sent, 0);
      assert.equal((await admin.query("SELECT detail_count FROM crm_reminder_audit WHERE event='ACCEPTED' AND delivery_id=$1", [sent[0].messageId])).rows[0].detail_count, 1);
      const current = (await programs.read(sa.cookie)).reminderSettings!;
      const zone = 'Pacific/Kiritimati', parts = new Intl.DateTimeFormat('en', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date());
      const localMinute = Number(parts.find(p => p.type === 'hour')!.value) * 60 + Number(parts.find(p => p.type === 'minute')!.value);
      const zoneQuiet = (localMinute + 60) % 1440 || 1;
      await programs.write(sa.cookie, { ...settings, timeZone: zone, quietStart: zoneQuiet, quietEnd: (zoneQuiet + 1) % 1440, expectedVersion: current.version, idempotencyKey: randomUUID() });
      assert.equal((await make().dispatch()).sent, 0, 'Timezone changes cannot create a second daily summary');
      await programs.write(sa.cookie, { ...settings, expectedVersion: current.version + 1, idempotencyKey: randomUUID() });
    });
    await t.test('ambiguous/manual contact permission yields dashboard-only email, never personal prospect details', async () => {
      const recipient = await actor(); await task(recipient); await only(recipient);
      const before = sent.length; assert.equal((await make().dispatch()).sent, 1); assert.equal(sent.length, before + 1);
      assert.equal(sent.at(-1)!.destination, recipient.email); assert.ok(sent.at(-1)!.text.includes('/dashboard/crm'));
      assert.ok(!sent.at(-1)!.text.includes('Private manual prospect')); assert.ok(!sent.at(-1)!.text.includes('Halo'));
    });
    await t.test('queued stale opt-out is rechecked after locks and never reaches SMTP', async () => {
      const recipient = await actor(), lead = await task(recipient, true); await only(recipient);
      const held = await pool.connect(); await held.query('BEGIN'); await held.query('SELECT id FROM crm_leads WHERE id=$1 FOR UPDATE', [lead]);
      const before = sent.length, run = make().dispatch();
      try {
        for (let attempt = 0; attempt < 100; attempt++) {
          if ((await admin.query("SELECT id FROM crm_reminder_deliveries WHERE member_id=$1 AND state='SENDING'", [recipient.id])).rowCount) break;
          await new Promise(resolve => setTimeout(resolve, 10));
        }
        await held.query("INSERT INTO crm_contact_stops(lead_id,owner_member_id,reason) VALUES($1,$2,'OPT_OUT')", [lead, recipient.id]);
        await held.query('COMMIT');
      } finally { await held.query('ROLLBACK'); held.release(); }
      assert.equal((await run).sent, 0); assert.equal(sent.length, before);
      assert.equal((await admin.query('SELECT state FROM crm_reminder_deliveries WHERE member_id=$1', [recipient.id])).rows[0].state, 'SKIPPED');
    });
    await t.test('credential/recipient changes, suspended member and withdrawn permission prevent delivery', async () => {
      const recipient = await actor(); await task(recipient); await only(recipient);
      await write(recipient, { action: 'reminderPreference', enabled: false }); assert.equal((await make().dispatch()).sent, 0);
      await optin(recipient);
      await admin.query("UPDATE members SET status='Suspend' WHERE id=$1", [recipient.id]); assert.equal((await make().dispatch()).sent, 0);
      await admin.query("UPDATE members SET status='Aktif' WHERE id=$1", [recipient.id]);
      await admin.query("UPDATE login_credentials SET email='changed-smart@example.test' WHERE member_id=$1", [recipient.id]);
      const before = sent.length; assert.equal((await make().dispatch()).sent, 0); assert.equal(sent.length, before);
      enabledActors.length = 0; // Its old session is revoked by the credential version change.
    });
    await t.test('known nonacceptance retries with backoff; ambiguous SMTP result is never automatically retried', async () => {
      const recipient = await actor(); await task(recipient); await only(recipient);
      const failed = make({ channel: 'email', async send() { throw new SmtpDeliveryError('NOT_ACCEPTED'); } });
      assert.equal((await failed.dispatch()).retried, 1); assert.equal((await failed.dispatch()).retried, 0);
      assert.equal((await admin.query('SELECT state,attempts FROM crm_reminder_deliveries WHERE member_id=$1', [recipient.id])).rows[0].state, 'PENDING');
      // Fixture advances only the retry timestamp; the production guard is restored in the same transaction.
      await admin.query(`BEGIN; ALTER TABLE crm_reminder_deliveries DISABLE TRIGGER crm_reminder_delivery_guard;
        UPDATE crm_reminder_deliveries SET next_attempt_at=clock_timestamp()-interval '1 second' WHERE member_id=${recipient.id};
        ALTER TABLE crm_reminder_deliveries ENABLE TRIGGER crm_reminder_delivery_guard; COMMIT`);
      const uncertain = make({ channel: 'email', async send(message) { sent.push(message); throw new SmtpDeliveryError('UNKNOWN'); } });
      assert.equal((await uncertain.dispatch()).unknown, 1);
      const before = sent.length; assert.equal((await uncertain.dispatch()).unknown, 0); assert.equal(sent.length, before);
      assert.equal((await admin.query('SELECT state FROM crm_reminder_deliveries WHERE member_id=$1', [recipient.id])).rows[0].state, 'UNKNOWN');
    });
    await t.test('audit/commit failure after SMTP acceptance records uncertainty instead of sending again', async () => {
      const recipient = await actor(); await task(recipient); await only(recipient);
      await admin.query("CREATE FUNCTION fail_smart_audit_fixture() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.event='ACCEPTED' THEN RAISE EXCEPTION 'Synthetic acceptance audit failure'; END IF; RETURN NEW; END $$; CREATE TRIGGER fail_smart_audit_fixture BEFORE INSERT ON crm_reminder_audit FOR EACH ROW EXECUTE FUNCTION fail_smart_audit_fixture()");
      try {
        assert.equal((await make().dispatch()).unknown, 1);
        const before = sent.length; assert.equal((await make().dispatch()).sent, 0); assert.equal(sent.length, before);
      } finally { await admin.query('DROP TRIGGER fail_smart_audit_fixture ON crm_reminder_audit; DROP FUNCTION fail_smart_audit_fixture()'); }
      assert.equal((await admin.query('SELECT state FROM crm_reminder_deliveries WHERE member_id=$1', [recipient.id])).rows[0].state, 'UNKNOWN');
      await assert.rejects(admin.query('DELETE FROM crm_reminder_audit'));
    });
    await t.test('expired in-flight delivery is audited as unknown and cannot be resent after a worker crash', async () => {
      const recipient = await actor(); await task(recipient); await only(recipient);
      const policy = (await programs.read(sa.cookie)).reminderSettings!, job = randomUUID();
      await admin.query(`INSERT INTO crm_reminder_deliveries(id,member_id,activity_day,settings_id,preference_id)
        VALUES($1,$2,(clock_timestamp() AT TIME ZONE $3)::date,$4,(SELECT id FROM crm_reminder_preferences WHERE member_id=$2 ORDER BY version DESC LIMIT 1))`, [job, recipient.id, policy.time_zone, policy.id]);
      await admin.query("UPDATE crm_reminder_deliveries SET state='SENDING',attempts=1,lease_token=$2,lease_expires_at=clock_timestamp()-interval '1 second' WHERE id=$1", [job, randomUUID()]);
      const before = sent.length, result = await make().dispatch();
      assert.equal(result.unknown, 1); assert.equal(result.sent, 0); assert.equal(sent.length, before);
      assert.equal((await admin.query('SELECT code FROM crm_reminder_audit WHERE delivery_id=$1', [job])).rows[0].code, 'EXPIRED_ATTEMPT');
    });
  } finally { await admin.query(dueDefinition); }
}
