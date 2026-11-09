import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import pg from 'pg';
import { createLoginService, provisionLoginCredential } from '../lib/auth/service.ts';
import { SESSION_COOKIE } from '../lib/auth/primitives.ts';
import { createVerificationService, assertCandidateVerification, type ProcessCredential } from '../lib/verification/service.ts';
import { createMemberCrm } from '../lib/crm/service.ts';
import { createReferralCapture } from '../lib/crm/capture.ts';
import { handleCrm, handleReferralCapture } from '../lib/crm/http.ts';
import { createRegistrationConfiguration } from '../lib/registration/configuration.ts';
import { recordConsent } from '../lib/registration/consent.ts';
import { registerWithVoucher } from '../lib/registration/registration.ts';
import { createVoucherPurchaseService } from '../lib/vouchers/purchases.ts';
import { testPolicy } from './helpers/verification.ts';
import { testAuthOptions, testVoucherAuthorization } from './helpers/member-authorization.ts';
import { testRecipient } from './helpers/shipping-recipient.ts';
import { testCrmBrowser } from './helpers/crm-browser.ts';
import { testBusinessFunnel } from './helpers/crm-business-funnel.ts';
import { testDailyCrm } from './helpers/crm-daily.ts';
import { testSmartReminders } from './helpers/crm-smart-reminders.ts';

test('CRM member foundation on disposable PostgreSQL with real session/OTP/registration services', { skip: !process.env.HEPIPRO_TEST_DB_URL, timeout: 240000 }, async t => {
  const url = process.env.HEPIPRO_TEST_DB_URL!, admin = new pg.Client({ connectionString: url });
  await admin.connect(); let schema: string | undefined, pool: pg.Pool | undefined;
  try {
    assert.equal((await admin.query('SELECT current_database() AS db')).rows[0].db, 'hepipro_p02a_test');
    schema = `crm_${process.pid}_${randomBytes(4).toString('hex')}`;
    await admin.query(`CREATE SCHEMA ${schema}`); await admin.query(`SET search_path TO ${schema}`);
    const dir = path.resolve(import.meta.dirname, '../../../db/migrations');
    for (const file of (await readdir(dir)).filter(f => f.endsWith('.up.sql')).sort()) await admin.query(await readFile(path.join(dir, file), 'utf8'));
    await t.test('migration, indexed ownership and empty rollback/reapply', async () => {
      assert.equal((await admin.query("SELECT count(*)::int AS n FROM pg_indexes WHERE schemaname=current_schema() AND indexname LIKE 'crm_%'")).rows[0].n >= 8, true);
      await admin.query(await readFile(path.join(dir, '0024_crm_business_funnel.down.sql'), 'utf8'));
      await admin.query(await readFile(path.join(dir, '0023_crm_smart_reminders.down.sql'), 'utf8'));
      await admin.query(await readFile(path.join(dir, '0022_crm_daily_followup.down.sql'), 'utf8'));
      await admin.query(await readFile(path.join(dir, '0021_crm_internal_automation.down.sql'), 'utf8'));
      await admin.query(await readFile(path.join(dir, '0020_member_crm.down.sql'), 'utf8'));
      assert.equal((await admin.query("SELECT to_regclass('crm_leads') AS name")).rows[0].name, null);
      await admin.query(await readFile(path.join(dir, '0020_member_crm.up.sql'), 'utf8'));
      await admin.query(await readFile(path.join(dir, '0021_crm_internal_automation.up.sql'), 'utf8'));
      await admin.query(await readFile(path.join(dir, '0022_crm_daily_followup.up.sql'), 'utf8'));
      await admin.query(await readFile(path.join(dir, '0023_crm_smart_reminders.up.sql'), 'utf8'));
      await admin.query(await readFile(path.join(dir, '0024_crm_business_funnel.up.sql'), 'utf8'));
    });
    pool = new pg.Pool({ connectionString: url, max: 2, options: `-c search_path=${schema}`, statement_timeout: 15000 }); const db = pool;
    const fingerprintSecret = randomBytes(48).toString('hex'), messages: { challengeId: string; code: string; destination: string }[] = [];
    const common = { pool: db, policy: testPolicy, otpSecret: randomBytes(48).toString('hex'), fingerprintSecret,
      email: { async send(m: { challengeId: string; code: string; destination: string }) { messages.push(m); } },
      whatsapp: { async send() { throw new Error('Unavailable test WA'); } }, adminAuth: testAuthOptions };
    const otp = createVerificationService({ ...common, purpose: 'login_mfa' });
    const registrationOtp = createVerificationService({ ...common, purpose: 'registration' });
    const captureOtp = createVerificationService({ ...common, purpose: 'crm_capture' });
    const auth = createLoginService({ pool: db, otp, issuer: 'isolated-crm-test', secret: randomBytes(48).toString('hex'), rateSecret: fingerprintSecret,
      policy: { sessionSeconds: 3600, pendingSeconds: 300, freshMfaSeconds: 300, windowSeconds: 900, accountLimit: 100, globalLimit: 100, passwordMinLength: 15 } });
    const actors: { id: string; code: string; cookie: string }[] = [];
    for (let i = 0; i < 3; i++) {
      const member = (await admin.query("INSERT INTO members(status) VALUES('Aktif') RETURNING id,member_code")).rows[0];
      const email = `crm-actor-${i}@example.test`, password = 'synthetic-crm-test-password';
      await provisionLoginCredential(db, { memberId: member.id, email, password, enabled: true, contactVerificationRef: 'synthetic-test-only' }, 15);
      if (i === 2) await admin.query('INSERT INTO verification_superadmins(member_id,enabled) VALUES($1,true)', [member.id]);
      const login = await auth.login({ email, password }, null); let cookie = `${SESSION_COOKIE}=${login.cookie.value}`;
      if (i === 2) { const sent = await auth.sendMfa(cookie), code = messages.find(m => m.challengeId === sent.challengeId)!.code;
        cookie = `${SESSION_COOKIE}=${(await auth.verifyMfa(cookie, { ...sent, code, rememberDevice: false })).cookie.value}`; }
      actors.push({ id: member.id, code: member.member_code, cookie });
    }
    const [owner, other, sa] = actors;
    const service = createMemberCrm(auth, fingerprintSecret), captureSecret = randomBytes(48).toString('hex');
    const capture = createReferralCapture({ pool: db, secret: captureSecret, contextSeconds: 900, verification: () => captureOtp });
    const origin = 'https://hepipro.test';
    const request = (url: string, value?: unknown, cookie: string | null = owner.cookie, requestOrigin = origin) => new Request(origin + url, {
      method: value === undefined ? 'GET' : 'POST', headers: { origin: requestOrigin, 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}) }, body: value === undefined ? undefined : JSON.stringify(value),
    });
    const call = (value?: unknown, cookie: string | null = owner.cookie, query = '', requestOrigin = origin) => handleCrm(request('/v1/crm' + query, value, cookie, requestOrigin), () => ({ service, origin }));
    const captureCall = (value?: unknown, cookie: string | null = null, query = '', requestOrigin = origin) => handleReferralCapture(request('/v1/crm/referral' + query, value, cookie, requestOrigin), () => ({ service: capture, origin, contextSeconds: 900 }));
    const write = (input: Record<string, unknown>, cookie = owner.cookie) => service.write(cookie, { ...input, idempotencyKey: randomUUID() });
    let leadId = '';
    await t.test('manual capture is private, idempotent and concurrent duplicate-safe', async () => {
      const input = { action: 'create', name: 'Synthetic CRM candidate', email: 'candidate@example.test', idempotencyKey: randomUUID() };
      const result = await Promise.all([service.write(owner.cookie, input), service.write(owner.cookie, input)]);
      assert.equal(result[0].id, result[1].id); assert.equal(result.filter(r => r.replayed).length, 1); leadId = result[0].id;
      assert.equal((await service.read(owner.cookie)).counts.PROSPECT, '1');
      assert.equal((await service.read(other.cookie)).leads.length, 0);
      assert.equal((await call(undefined, other.cookie, '?leadId=' + leadId)).status, 404);
      assert.equal((await call({ ...input, name: 'Altered' })).status, 409);
      assert.equal((await call({ ...input, idempotencyKey: randomUUID() })).status, 409);
      assert.equal((await call()).headers.get('Cache-Control'), 'no-store');
      assert.equal((await service.detail(owner.cookie, leadId)).lead.requested_contact, false);
    });
    await t.test('session, CSRF, forged owner, IDOR and direct Registered are rejected', async () => {
      for (const cookie of [null, `${SESSION_COOKIE}=forged`]) assert.equal((await call(undefined, cookie)).status, 401);
      const input = { action: 'note', leadId, note: 'Test note', idempotencyKey: randomUUID() };
      assert.equal((await call(input, other.cookie)).status, 404);
      assert.equal((await call(input, owner.cookie, '', 'https://evil.test')).status, 403);
      assert.equal((await call({ ...input, ownerId: other.id })).status, 400);
      assert.equal((await call({ action: 'stage', leadId, stage: 'REGISTERED', expectedVersion: 1, idempotencyKey: randomUUID() })).status, 400);
      assert.equal((await call(undefined, owner.cookie, '?leadId=' + leadId + '&stage=PROSPECT')).status, 400);
      assert.equal((await call(undefined, owner.cookie, '?ownerId=' + other.id)).status, 400);
      await assert.rejects(admin.query("UPDATE crm_leads SET stage='REGISTERED',registration_id=999 WHERE id=$1", [leadId]));
      await assert.rejects(admin.query('UPDATE crm_leads SET owner_member_id=$2 WHERE id=$1', [leadId, other.id]));
    });
    await t.test('pipeline changes have optimistic concurrency and immutable interaction history', async () => {
      let expectedVersion = 1;
      for (const stage of ['CONTACTED', 'FOLLOW_UP', 'INTERESTED']) {
        await write({ action: 'stage', leadId, stage, expectedVersion }); expectedVersion++;
      }
      assert.equal((await service.detail(owner.cookie, leadId)).lead.version, 4);
      assert.equal((await call({ action: 'stage', leadId, stage: 'CONTACTED', expectedVersion: 1, idempotencyKey: randomUUID() })).status, 409);
      await write({ action: 'note', leadId, note: 'Synthetic discussion only; no claims.' });
      const detail = await service.detail(owner.cookie, leadId);
      assert.equal(detail.activities.filter(a => a.kind === 'STAGE_CHANGED').length, 3);
      assert.ok(detail.activities.some(a => a.note === 'Synthetic discussion only; no claims.'));
      await assert.rejects(admin.query('DELETE FROM crm_activities WHERE lead_id=$1', [leadId]));
    });
    await t.test('follow-up reminders become due without workers, finish once and stay private', async () => {
      const dueAt = new Date(Date.now() - 60000).toISOString();
      const input = { action: 'schedule', leadId, title: 'Synthetic overdue task', dueAt, idempotencyKey: randomUUID() };
      const [a, b] = await Promise.all([service.write(owner.cookie, input), service.write(owner.cookie, input)]);
      assert.equal(a.id, b.id); assert.equal((await service.read(owner.cookie)).due, '1');
      assert.equal((await service.read(other.cookie)).reminders.length, 0);
      assert.equal((await call({ action: 'followup', leadId, followupId: a.id, status: 'DONE', idempotencyKey: randomUUID() }, other.cookie)).status, 404);
      const finish = { action: 'followup', leadId, followupId: a.id, status: 'DONE', idempotencyKey: randomUUID() };
      await service.write(owner.cookie, finish); assert.equal((await service.write(owner.cookie, finish)).replayed, true);
      assert.equal((await service.read(owner.cookie)).due, '0');
      assert.equal((await service.detail(owner.cookie, leadId)).activities.filter(a => a.kind === 'FOLLOWUP_DONE').length, 1);
    });
    await t.test('templates are member-owned, versioned drafts and have no outbound action', async () => {
      for (const kind of ['SHARING', 'EDUCATION', 'NURTURING']) await write({ action: 'template', kind, title: 'Synthetic draft', body: 'Test-only draft {referral}' });
      await write({ action: 'template', kind: 'SHARING', title: 'Revised synthetic draft', body: 'Test-only revision {referral}' });
      const view = await service.read(owner.cookie); assert.equal(view.templates.length, 3); assert.equal(view.templates.find(t => t.kind === 'SHARING')!.version, 2);
      assert.equal((await service.read(other.cookie)).templates.length, 0);
      assert.equal((await call({ action: 'send', leadId, idempotencyKey: randomUUID() })).status, 400);
      assert.equal(view.referral, `https://hepipro.com/${owner.code.toLowerCase()}`);
    });
    await t.test('public capture fails closed without published privacy or verified consent', async () => {
      assert.equal((await capture.info(owner.code.toLowerCase())).ready, false);
      assert.equal((await captureCall({ action: 'start', ref: owner.code, name: 'Synthetic', email: 'public@example.test', privacyVersion: 'none', requestContact: true })).status, 503);
      assert.equal((await captureCall(undefined, null, '?ref=HP999999999')).status, 404);
      assert.equal((await captureCall({ action: 'verify', code: '123456' })).status, 409);
    });
    const config = createRegistrationConfiguration(db, auth);
    await config.write(sa.cookie, { kind: 'consent', title: 'Synthetic test-only terms', version: 'crm-test-terms-v1', body: 'Synthetic test fixture. Not legal text.',
      privacyTitle: 'Synthetic test privacy', privacyVersion: 'crm-test-privacy-v1', privacyBody: 'Synthetic isolated test fixture only.', sourceRef: 'test-only-approval', status: 'Published', approved: true, reason: 'Synthetic isolated test document' });
    const startInput = (email = 'referral@example.test') => ({ action: 'start', ref: owner.code.toLowerCase(), name: 'Synthetic referral candidate', email, privacyVersion: 'crm-test-privacy-v1', requestContact: true });
    let captureCookie = '';
    await t.test('public referral verifies receiver, keeps cookies secret and deduplicates concurrent submissions', async () => {
      assert.equal((await captureCall({ ...startInput(), requestContact: false })).status, 400);
      assert.equal((await captureCall({ ...startInput(), ownerId: other.id })).status, 400);
      assert.equal((await captureCall(startInput(), null, '', 'https://evil.test')).status, 403);
      const response = await captureCall(startInput()); assert.equal(response.status, 200);
      const setCookie = response.headers.get('Set-Cookie')!; assert.match(setCookie, /Secure; HttpOnly; SameSite=Strict/);
      captureCookie = setCookie.split(';')[0]; assert.deepEqual(await response.json(), { status: 'Sent' });
      const sent = messages.at(-1)!;
      assert.equal((await captureCall({ action: 'verify', code: 'wrong' }, captureCookie)).status, 400);
      const result = await Promise.all([captureCall({ action: 'verify', code: sent.code }, captureCookie), captureCall({ action: 'verify', code: sent.code }, captureCookie)]);
      assert.deepEqual(result.map(r => r.status), [200, 200]);
      assert.equal((await captureCall({ action: 'verify', code: sent.code }, captureCookie)).status, 200);
      const view = await service.read(owner.cookie), lead = view.leads.find(l => l.email === 'referral@example.test')!;
      assert.equal(lead.source, 'REFERRAL'); assert.equal(lead.requested_contact, true);
      assert.equal((await admin.query('SELECT count(*)::text AS n FROM crm_capture_receipts')).rows[0].n, '1');
      assert.equal((await service.read(other.cookie)).leads.length, 0);
      assert.equal((await captureCall({ action: 'verify', code: sent.code }, '__Host-hepipro-crm-capture=fabricated')).status, 409);
      const process = (await admin.query("SELECT id FROM verification_processes WHERE purpose='crm_capture' ORDER BY created_at DESC LIMIT 1")).rows[0];
      await assert.rejects(registrationOtp.verifyOtp({ processId: process.id, token: 'a'.repeat(43) }, { challengeId: sent.challengeId, code: sent.code, ip: '127.0.0.1' }));
    });
    await t.test('failed provider never claims sent, records lead or grants permission', async () => {
      const failed = createVerificationService({ ...common, purpose: 'crm_capture', email: { async send() { throw new Error('Synthetic provider failure'); } } });
      const unavailable = createReferralCapture({ pool: db, secret: captureSecret, contextSeconds: 900, verification: () => failed });
      const { action: _action, ...value } = startInput('failed@example.test'); void _action;
      await assert.rejects(unavailable.start(value));
      assert.equal((await service.read(owner.cookie)).leads.some(l => l.email === 'failed@example.test'), false);
    });
    const workflowInput = async (stage: string, steps: { kind: string; title: string; delayMinutes: number; templateId: string | null }[], enabled = true) => ({
      action: 'workflow', stage, steps, enabled, reason: 'Synthetic isolated workflow configuration', idempotencyKey: randomUUID(),
      expectedVersion: (await service.read(owner.cookie)).automation.workflows.find(w => w.stage === stage)?.version ?? null,
    });
    const templateIds = (await service.read(owner.cookie)).templates;
    const education = templateIds.find(t => t.kind === 'EDUCATION')!, sharing = templateIds.find(t => t.kind === 'SHARING')!;
    const workflowSteps = [
      { kind: 'FOLLOW_UP', title: 'Synthetic first follow-up', delayMinutes: 0, templateId: null },
      { kind: 'EDUCATION', title: 'Synthetic education sequence', delayMinutes: 0, templateId: education.id },
      { kind: 'SHARING', title: 'Synthetic personal sharing', delayMinutes: 0, templateId: sharing.id },
    ];
    await t.test('workflow configuration is scoped, versioned, idempotent and rejects unowned material', async () => {
      const input = await workflowInput('PROSPECT', workflowSteps);
      const otherTemplate = await write({ action: 'template', kind: 'EDUCATION', title: 'Other private draft', body: 'Other private draft only' }, other.cookie);
      assert.equal((await call({ ...input, steps: [{ ...workflowSteps[1], templateId: otherTemplate.id }] })).status, 400);
      assert.equal((await call({ ...input, steps: [], idempotencyKey: randomUUID() })).status, 400);
      assert.equal((await call({ ...input, ownerId: other.id })).status, 400);
      const results = await Promise.all([service.write(owner.cookie, input), service.write(owner.cookie, input)]);
      assert.equal(results[0].id, results[1].id); assert.equal(results.filter(r => r.replayed).length, 1);
      assert.equal((await call({ ...input, idempotencyKey: randomUUID() })).status, 409);
      const view = await service.read(owner.cookie);
      assert.equal(view.automation.workflows.length, 1); assert.equal(view.automation.workflows[0].steps.length, 3);
      assert.equal((await service.read(other.cookie)).automation.workflows.length, 0);
      await assert.rejects(admin.query('UPDATE crm_workflow_versions SET enabled=false WHERE id=$1', [results[0].id]));
      await assert.rejects(admin.query("INSERT INTO crm_workflow_steps(workflow_id,position,kind,title,delay_minutes) VALUES($1,4,'FOLLOW_UP','Late insertion',0)", [results[0].id]));
    });
    await t.test('automatic follow-up, nurturing and sharing enroll once under concurrent create and refresh', async () => {
      const input = { action: 'create', name: 'Synthetic automatic candidate', email: 'automatic@example.test', idempotencyKey: randomUUID() };
      const results = await Promise.all([service.write(owner.cookie, input), service.write(owner.cookie, input)]);
      const autoId = results[0].id;
      await Promise.all([service.read(owner.cookie), service.read(owner.cookie)]);
      let detail = await service.detail(owner.cookie, autoId);
      assert.equal(detail.followups.length, 3);
      assert.equal((await admin.query('SELECT count(*)::text AS n FROM crm_workflow_runs WHERE lead_id=$1', [autoId])).rows[0].n, '1');
      const first = detail.followups.find(f => f.position === 1)!, second = detail.followups.find(f => f.position === 2)!, third = detail.followups.find(f => f.position === 3)!;
      assert.equal(second.can_complete, false);
      assert.equal((await call({ action: 'followup', leadId: autoId, followupId: second.id, status: 'DONE', idempotencyKey: randomUUID() })).status, 409);
      await assert.rejects(admin.query("UPDATE crm_followups SET status='DONE' WHERE id=$1", [second.id]));
      const complete = { action: 'followup', leadId: autoId, followupId: first.id, status: 'DONE', idempotencyKey: randomUUID() };
      await Promise.all([service.write(owner.cookie, complete), service.write(owner.cookie, complete)]);
      detail = await service.detail(owner.cookie, autoId); assert.equal(detail.followups.find(f => f.id === second.id)!.can_complete, false);
      assert.equal((await call({ action: 'followup', leadId: autoId, followupId: second.id, status: 'DONE', idempotencyKey: randomUUID() })).status, 409);
      // Advance only this disposable schema's day clock; production has no time override.
      await admin.query("CREATE OR REPLACE FUNCTION crm_daily_day() RETURNS date LANGUAGE sql VOLATILE AS $$ SELECT (clock_timestamp() AT TIME ZONE 'UTC')::date+1 $$");
      await write({ action: 'followup', leadId: autoId, followupId: second.id, status: 'DONE' });
      await admin.query("CREATE OR REPLACE FUNCTION crm_daily_day() RETURNS date LANGUAGE sql VOLATILE AS $$ SELECT (clock_timestamp() AT TIME ZONE 'UTC')::date+2 $$");
      await write({ action: 'followup', leadId: autoId, followupId: third.id, status: 'DONE' });
      await admin.query("CREATE OR REPLACE FUNCTION crm_daily_day() RETURNS date LANGUAGE sql VOLATILE AS $$ SELECT (clock_timestamp() AT TIME ZONE 'UTC')::date $$");
      assert.equal((await admin.query('SELECT status FROM crm_workflow_runs WHERE lead_id=$1', [autoId])).rows[0].status, 'COMPLETED');
      assert.equal((await service.detail(owner.cookie, autoId)).lead.stage, 'PROSPECT', 'completing internal tasks never registers a member');
      assert.ok(BigInt((await service.read(owner.cookie)).automation.completedTasks) >= BigInt(4));
    });
    await t.test('new workflow/template versions preserve tasks; stage change cancels only automatic pending work', async () => {
      const candidate = await write({ action: 'create', name: 'Synthetic pinned workflow', email: 'pinned-workflow@example.test' });
      const before = await service.detail(owner.cookie, candidate.id), oldBody = before.followups.find(f => f.position === 2)!.template_body;
      await write({ action: 'template', kind: 'EDUCATION', title: 'New synthetic education', body: 'Updated synthetic material only' });
      await service.write(owner.cookie, await workflowInput('PROSPECT', workflowSteps.map((s, i) => i === 0 ? { ...s, title: 'New future workflow title' } : s)));
      await service.read(owner.cookie);
      const pinned = await service.detail(owner.cookie, candidate.id);
      assert.equal(pinned.followups.length, 3); assert.equal(pinned.followups.find(f => f.position === 1)!.title, 'Synthetic first follow-up');
      assert.equal(pinned.followups.find(f => f.position === 2)!.template_body, oldBody);
      await write({ action: 'schedule', leadId: candidate.id, title: 'Manual task preserved', dueAt: new Date().toISOString() });
      await write({ action: 'stage', leadId: candidate.id, stage: 'CONTACTED', expectedVersion: pinned.lead.version });
      const changed = await service.detail(owner.cookie, candidate.id);
      assert.equal(changed.followups.filter(f => f.automation_kind && f.status === 'CANCELLED').length, 3);
      assert.equal(changed.followups.find(f => !f.automation_kind)!.status, 'PENDING');
    });
    await t.test('manual stop cancels remaining sequence; future tasks cannot be completed early', async () => {
      const candidate = await write({ action: 'create', name: 'Synthetic stopped workflow', email: 'stopped-workflow@example.test' });
      const detail = await service.detail(owner.cookie, candidate.id);
      await write({ action: 'followup', leadId: candidate.id, followupId: detail.followups.find(f => f.position === 1)!.id, status: 'CANCELLED' });
      assert.equal((await service.detail(owner.cookie, candidate.id)).followups.filter(f => f.status === 'CANCELLED').length, 3);
      await service.read(owner.cookie); assert.equal((await service.detail(owner.cookie, candidate.id)).followups.length, 3, 'refresh cannot restart a stopped entry');
      await service.write(owner.cookie, await workflowInput('PROSPECT', [{ ...workflowSteps[0], delayMinutes: 60 }]));
      const future = await write({ action: 'create', name: 'Synthetic future workflow', email: 'future-workflow@example.test' });
      const task = (await service.detail(owner.cookie, future.id)).followups[0]; assert.equal(task.can_complete, false);
      assert.equal((await call({ action: 'followup', leadId: future.id, followupId: task.id, status: 'DONE', idempotencyKey: randomUUID() })).status, 409);
      assert.equal((await call({ action: 'followup', leadId: future.id, followupId: task.id, status: 'CANCELLED', idempotencyKey: randomUUID() }, other.cookie)).status, 404);
    });
    await t.test('failed automatic task creation rolls back the entire CRM enrollment', async () => {
      await admin.query("CREATE FUNCTION fail_crm_automation_test() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.workflow_run_id IS NOT NULL THEN RAISE EXCEPTION 'Synthetic task failure'; END IF; RETURN NEW; END $$; CREATE TRIGGER fail_crm_automation_test BEFORE INSERT ON crm_followups FOR EACH ROW EXECUTE FUNCTION fail_crm_automation_test()");
      try {
        assert.equal((await call({ action: 'create', name: 'Synthetic enrollment failure', email: 'failed-enrollment@example.test', idempotencyKey: randomUUID() })).status, 503);
        assert.equal((await admin.query("SELECT count(*)::text AS n FROM crm_leads WHERE email='failed-enrollment@example.test'")).rows[0].n, '0');
      } finally { await admin.query('DROP TRIGGER fail_crm_automation_test ON crm_followups; DROP FUNCTION fail_crm_automation_test()'); }
    });
    await t.test('public referral follows configured workflow; pausing stops work without touching manual tasks', async () => {
      const response = await captureCall(startInput('auto-funnel@example.test')); assert.equal(response.status, 200);
      const cookie = response.headers.get('Set-Cookie')!.split(';')[0], sent = messages.at(-1)!;
      assert.equal((await captureCall({ action: 'verify', code: sent.code }, cookie)).status, 200);
      const lead = (await service.read(owner.cookie)).leads.find(l => l.email === 'auto-funnel@example.test')!;
      assert.equal((await service.detail(owner.cookie, lead.id)).followups.length, 1);
      await service.write(owner.cookie, await workflowInput('PROSPECT', [], false));
      assert.equal((await service.detail(owner.cookie, lead.id)).followups[0].status, 'CANCELLED');
      const noWorkflow = await write({ action: 'create', name: 'Synthetic automation disabled', email: 'automation-disabled@example.test' });
      assert.equal((await service.detail(owner.cookie, noWorkflow.id)).followups.length, 0);
      await assert.rejects(admin.query(await readFile(path.join(dir, '0021_crm_internal_automation.down.sql'), 'utf8'))); await admin.query('ROLLBACK');
    });
    const purchases = createVoucherPurchaseService({ pool: db, auth, codeSecret: randomBytes(48).toString('hex'), payments: { async verify(input) {
      if (typeof input !== 'string') throw new Error('Synthetic test receipt required');
      return { provider: 'isolated-crm-fixture', eventRef: `fixture-${input}`, transactionRef: `fixture-${input}`, orderId: input, amountIdr: '1000', currency: 'IDR', status: 'PAID' };
    } } });
    const group = await purchases.configureGroup(sa.cookie, { code: 'CRM-TEST', buyerRole: 'Member', valueGroupRef: 'crm-test-products', minimumVouchers: 1, voucherQuantity: 6, grossTotalIdr: '1000', rebateIdr: '0', enabled: true, reason: 'Synthetic fixture only' });
    const purchase = await purchases.createOrder(owner.cookie, { groupId: group.id, idempotencyKey: 'crm-test-purchase' }); await purchases.confirmPayment(purchase.orderId);
    const vouchers = (await purchases.wallet(owner.cookie, { limit: 100 })).vouchers;
    await admin.query("INSERT INTO packages(kind,code,name,is_active) VALUES('REGISTRATION','CRM-TEST-REG','Synthetic CRM product',true)");
    async function provenRegistration(contact: string, voucherIndex: number, sponsorCode = owner.code) {
      const credential = await registrationOtp.createProcess({ email: contact, ip: '127.0.0.1' });
      const challenge = await registrationOtp.sendOtp(credential, { channel: 'email', destination: contact, ip: '127.0.0.1' });
      await registrationOtp.verifyOtp(credential, { ...challenge, code: messages.find(m => m.challengeId === challenge.challengeId)!.code, ip: '127.0.0.1' });
      const consent = await recordConsent(db, { verifiedSubjectRef: credential.subjectRef, consentVersion: 'crm-test-terms-v1', accepted: true });
      return { sponsorCode, packageCode: 'CRM-TEST-REG', voucherCode: vouchers[voucherIndex].code!, idempotencyKey: `crm-test-reg-${voucherIndex}`, verifiedSubjectRef: credential.subjectRef,
        verification: credential as ProcessCredential, voucherAuthorization: testVoucherAuthorization(owner.id), recipient: testRecipient, ...consent, requiredConsentVersion: 'crm-test-terms-v1' };
    }
    await t.test('legitimate registration converts only the final sponsor lead and retry has no extra conversion', async () => {
      await write({ action: 'create', name: 'Other owner private lead', email: 'candidate@example.test' }, other.cookie);
      await write({ action: 'schedule', leadId, title: 'Pending conversion task', dueAt: new Date().toISOString() });
      await service.write(owner.cookie, await workflowInput('INTERESTED', [workflowSteps[0]])); await service.read(owner.cookie);
      assert.equal((await service.detail(owner.cookie, leadId)).followups.some(f => !!f.automation_kind && f.status === 'PENDING'), true);
      const input = await provenRegistration('candidate@example.test', 0);
      const results = await Promise.all([registerWithVoucher(db, input), registerWithVoucher(db, input)]);
      assert.equal(results[0].registrationId, results[1].registrationId);
      const detail = await service.detail(owner.cookie, leadId);
      assert.equal(detail.lead.stage, 'REGISTERED'); assert.equal(detail.lead.member_code, results[0].memberCode);
      assert.equal(detail.activities.filter(a => a.kind === 'REGISTERED').length, 1);
      assert.equal(detail.followups.filter(f => f.status === 'PENDING').length, 0);
      assert.equal((await admin.query("SELECT count(*)::text AS n FROM crm_workflow_runs WHERE lead_id=$1 AND status='ACTIVE'", [leadId])).rows[0].n, '0');
      assert.equal((await service.read(other.cookie)).counts.REGISTERED, '0');
      assert.equal((await call({ action: 'stage', leadId, stage: 'PROSPECT', expectedVersion: detail.lead.version, idempotencyKey: randomUUID() })).status, 400);
      await assert.rejects(admin.query('DELETE FROM crm_leads WHERE id=$1', [leadId]));
    });
    await t.test('late transaction rollback restores prospect, VC, follow-up and member atomically', async () => {
      const created = await write({ action: 'create', name: 'Synthetic rollback candidate', email: 'rollback@example.test' });
      const input = await provenRegistration('rollback@example.test', 1), client = await db.connect();
      const before = (await admin.query('SELECT count(*)::text AS n FROM members')).rows[0].n;
      try {
        await client.query('BEGIN'); await registerWithVoucher(db, input, client);
        assert.equal((await client.query('SELECT stage FROM crm_leads WHERE id=$1', [created.id])).rows[0].stage, 'REGISTERED');
        await client.query('ROLLBACK');
      } finally { client.release(); }
      assert.equal((await service.detail(owner.cookie, created.id)).lead.stage, 'PROSPECT');
      assert.equal((await admin.query('SELECT count(*)::text AS n FROM members')).rows[0].n, before);
      assert.equal((await admin.query('SELECT count(*)::text AS n FROM voucher_redemptions WHERE voucher_id=$1', [vouchers[1].voucherId])).rows[0].n, '0');
      assert.equal((await service.detail(owner.cookie, created.id)).activities.some(a => a.kind === 'REGISTERED'), false);
    });
    await t.test('CRM OTP proof cannot be used for registration or manual approval', async () => {
      const process = await captureOtp.createProcess({ email: 'purpose@example.test', ip: '127.0.0.1' });
      const challenge = await captureOtp.sendOtp(process, { channel: 'email', destination: 'purpose@example.test', ip: '127.0.0.1' });
      await captureOtp.verifyOtp(process, { ...challenge, code: messages.find(m => m.challengeId === challenge.challengeId)!.code, ip: '127.0.0.1' });
      const client = await db.connect(); try { await assert.rejects(assertCandidateVerification(client, process, process.subjectRef)); } finally { client.release(); }
      await assert.rejects(captureOtp.requestManual(process, { channel: 'email', reason: 'Synthetic', evidenceRef: 'Synthetic', ip: '127.0.0.1' }));
    });
    await t.test('mutation and its audit roll back together on failure', async () => {
      const otherLead = (await service.read(other.cookie)).leads[0];
      await admin.query("CREATE FUNCTION fail_crm_test_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Synthetic audit failure'; END $$; CREATE TRIGGER fail_crm_test_audit BEFORE INSERT ON crm_activities FOR EACH ROW EXECUTE FUNCTION fail_crm_test_audit()");
      try {
        assert.equal((await call({ action: 'stage', leadId: otherLead.id, stage: 'CONTACTED', expectedVersion: otherLead.version, idempotencyKey: randomUUID() }, other.cookie)).status, 503);
        assert.equal((await service.detail(other.cookie, otherLead.id)).lead.stage, 'PROSPECT');
      } finally { await admin.query('DROP TRIGGER fail_crm_test_audit ON crm_activities; DROP FUNCTION fail_crm_test_audit()'); }
    });
    await t.test('suspended member cannot read or mutate CRM; history and ownership stay intact', async () => {
      const before = (await service.read(other.cookie)).leads.length;
      await admin.query("UPDATE members SET status='Suspend' WHERE id=$1", [other.id]);
      assert.equal((await call(undefined, other.cookie)).status, 403);
      assert.equal((await call({ action: 'note', leadId, note: 'Denied', idempotencyKey: randomUUID() }, other.cookie)).status, 403);
      assert.equal((await captureCall(undefined, null, '?ref=' + other.code)).status, 404);
      await admin.query("UPDATE members SET status='Aktif' WHERE id=$1", [other.id]);
      assert.equal((await service.read(other.cookie)).leads.length, before);
    });
    await t.test('Chromium CRM desktop/mobile, member workflow, referral capture and authorization', { skip: !process.env.HEPIPRO_BROWSER_APP_URL, timeout: 120000 }, async () => {
      await testCrmBrowser({ service, capture, auth, owner, other, sa, messages });
    });
    await testDailyCrm(t, { admin, service, auth, owner, other, sa });
    await testSmartReminders(t, { admin, pool: db, auth, service, capture, fingerprintSecret, other, sa, messages });
    await testBusinessFunnel(t, { admin, pool: db, service, auth, owner, other, sa });
    await t.test('rollback refuses populated evidence; revoked session loses every CRM access', async () => {
      await assert.rejects(admin.query(await readFile(path.join(dir, '0023_crm_smart_reminders.down.sql'), 'utf8'))); await admin.query('ROLLBACK');
      await assert.rejects(admin.query(await readFile(path.join(dir, '0022_crm_daily_followup.down.sql'), 'utf8'))); await admin.query('ROLLBACK');
      await assert.rejects(admin.query(await readFile(path.join(dir, '0020_member_crm.down.sql'), 'utf8'))); await admin.query('ROLLBACK');
      await auth.logout(other.cookie); assert.equal((await call(undefined, other.cookie)).status, 401);
      assert.equal((await call({ action: 'create', name: 'Denied', email: 'denied@example.test', idempotencyKey: randomUUID() }, other.cookie)).status, 401);
    });
  } finally {
    if (pool) await pool.end();
    if (schema) { await admin.query('ROLLBACK'); await admin.query('SET search_path TO public'); await admin.query(`DROP SCHEMA ${schema} CASCADE`); }
    await admin.end();
  }
});
