import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { TestContext } from 'node:test';
import type pg from 'pg';
import type { createMemberCrm } from '../../lib/crm/service.ts';
import type { createLoginService } from '../../lib/auth/service.ts';
import { createCrmPrograms } from '../../lib/crm/programs.ts';
import { handleCrmPrograms } from '../../lib/crm/program-http.ts';

type Actor = { id: string; cookie: string; code: string };
export async function testDailyCrm(t: TestContext, input: {
  admin: pg.Client; service: ReturnType<typeof createMemberCrm>; auth: ReturnType<typeof createLoginService>; owner: Actor; other: Actor; sa: Actor;
}) {
  const { admin, service, auth, owner, other, sa } = input, programs = createCrmPrograms(auth), origin = 'https://hepipro.test';
  const call = (value?: unknown, cookie: string | null = sa.cookie, requestOrigin = origin) => handleCrmPrograms(new Request(origin + '/v1/crm/programs', {
    method: value === undefined ? 'GET' : 'POST', headers: { origin: requestOrigin, 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: value === undefined ? undefined : JSON.stringify(value),
  }), () => ({ service: programs, origin }));
  const write = (value: Record<string, unknown>, cookie = owner.cookie) => service.write(cookie, { ...value, idempotencyKey: randomUUID() });
  const step = { title: 'Synthetic daily material', body: 'Test-only {nama_prospek}, {nama_sponsor}: {referral}', gapDays: 0,
    imageUrl: 'https://media.example.test/test.png', videoUrl: 'https://media.example.test/test.mp4', linkUrl: 'https://example.test/test-only' };
  const program = { action: 'program', stage: 'PROSPECT', expectedVersion: null as number | null, enabled: true, minuteUtc: 0,
    steps: [step, { ...step, title: 'Synthetic daily next', gapDays: 1 }], reason: 'Synthetic isolated daily program', idempotencyKey: randomUUID() };
  let programId = '', leadId = '';
  await t.test('daily program rejects non-Superadmin, forged session, CSRF and stale MFA', async () => {
    assert.equal((await call(undefined, owner.cookie)).status, 403);
    assert.equal((await call(undefined, null)).status, 401);
    assert.equal((await call(program, sa.cookie, 'https://evil.test')).status, 403);
    assert.equal((await call({ ...program, actorMemberId: sa.id })).status, 400);
    const stale = createCrmPrograms({ withSession: (cookie, action) => auth.withSession(cookie, (db, actor) => action(db, { ...actor, freshMfa: false })) });
    await assert.rejects(stale.write(sa.cookie, program), (e: unknown) => e instanceof Error && e.message === 'FORBIDDEN');
  });
  await t.test('Superadmin daily material is atomic, versioned, audited and concurrent retry-safe', async () => {
    const results = await Promise.all([programs.write(sa.cookie, program), programs.write(sa.cookie, program)]);
    programId = results[0].id; assert.equal(results[1].id, programId); assert.equal(results.filter(r => r.replayed).length, 1);
    const current = (await programs.read(sa.cookie)).programs.find(p => p.stage === 'PROSPECT')!;
    assert.equal(current.actor, sa.code); assert.equal(current.reason, program.reason); assert.equal(current.steps[1].gapDays, 1);
    assert.equal(current.steps[0].videoUrl, step.videoUrl); assert.ok(current.created_at);
    assert.equal((await call({ ...program, idempotencyKey: randomUUID() })).status, 409);
    await assert.rejects(admin.query('UPDATE crm_daily_programs SET version=2 WHERE id=$1', [programId]));
    assert.equal((await service.read(owner.cookie)).automation.managedStages.includes('PROSPECT'), true);
    await assert.rejects(write({ action: 'workflow', stage: 'PROSPECT', expectedVersion: null, enabled: false, steps: [], reason: 'Cannot override official program' }));
    assert.equal((await admin.query(`SELECT crm_step_due('2026-01-01 07:01Z',0,420)::text AS due`)).rows[0].due, '2026-01-02 07:00:00+00');
    assert.equal((await admin.query(`SELECT crm_step_due('2026-01-01 06:00Z',1440,420)::text AS due`)).rows[0].due, '2026-01-02 07:00:00+00');
  });
  // Deterministic due-time fixture, scoped solely to this disposable schema. No runtime bypass.
  const dueDefinition = (await admin.query("SELECT pg_get_functiondef('crm_step_due(timestamptz,integer,integer)'::regprocedure) AS sql")).rows[0].sql;
  await admin.query('CREATE OR REPLACE FUNCTION crm_step_due(started timestamptz, delay integer, minute_utc integer) RETURNS timestamptz LANGUAGE sql IMMUTABLE AS $$ SELECT started $$');
  try {
    await t.test('official daily program uses existing engine and one reminder across tasks and stage changes', async () => {
      const value = { action: 'create', name: 'Synthetic daily candidate', email: 'daily-candidate@example.test', idempotencyKey: randomUUID() };
      const created = await Promise.all([service.write(owner.cookie, value), service.write(owner.cookie, value)]); leadId = created[0].id;
      await Promise.all([service.read(owner.cookie), service.read(owner.cookie)]);
      let detail = await service.detail(owner.cookie, leadId);
      assert.equal(detail.followups.length, 2); assert.equal(detail.followups.find(f => f.position === 1)!.image_url, step.imageUrl);
      assert.equal((await service.read(owner.cookie)).reminders.filter(f => f.lead_id === leadId).length, 1);
      await write({ action: 'schedule', leadId, title: 'Extra manual fixture', dueAt: new Date().toISOString() });
      const first = detail.followups.find(f => f.position === 1)!, second = detail.followups.find(f => f.position === 2)!;
      const complete = { action: 'followup', leadId, followupId: first.id, status: 'DONE', idempotencyKey: randomUUID() };
      const results = await Promise.all([service.write(owner.cookie, complete), service.write(owner.cookie, complete)]);
      assert.equal(results.filter(r => r.replayed).length, 1);
      assert.equal((await service.read(owner.cookie)).reminders.filter(f => f.lead_id === leadId).length, 0);
      await assert.rejects(write({ action: 'followup', leadId, followupId: second.id, status: 'DONE' }));
      await assert.rejects(admin.query("UPDATE crm_followups SET status='DONE' WHERE id=$1", [second.id]));
      await write({ action: 'response', leadId, response: 'INTERESTED', expectedVersion: detail.lead.version });
      await write({ action: 'schedule', leadId, title: 'After-stage daily cap fixture', dueAt: new Date().toISOString() });
      detail = await service.detail(owner.cookie, leadId);
      assert.equal(detail.lead.stage, 'INTERESTED'); assert.equal(detail.followups.some(f => f.status === 'PENDING' && f.can_complete), false);
      assert.equal((await admin.query('SELECT count(*)::int AS n FROM crm_daily_actions WHERE lead_id=$1', [leadId])).rows[0].n, 1);
      await admin.query("CREATE OR REPLACE FUNCTION crm_daily_day() RETURNS date LANGUAGE sql VOLATILE AS $$ SELECT (clock_timestamp() AT TIME ZONE 'UTC')::date+1 $$");
      try {
        const tasks = (await service.detail(owner.cookie, leadId)).followups.filter(f => f.status === 'PENDING');
        const race = await Promise.allSettled(tasks.map(f => write({ action: 'followup', leadId, followupId: f.id, status: 'DONE' })));
        assert.equal(race.filter(r => r.status === 'fulfilled').length, 1);
      } finally { await admin.query("CREATE OR REPLACE FUNCTION crm_daily_day() RETURNS date LANGUAGE sql VOLATILE AS $$ SELECT (clock_timestamp() AT TIME ZONE 'UTC')::date $$"); }
      await assert.rejects(write({ action: 'response', leadId, response: 'OPT_OUT', expectedVersion: detail.lead.version }, other.cookie));
    });
    await t.test('rejection and opt-out atomically stop all tasks and cannot be silently reactivated', async () => {
      for (const response of ['REJECTED', 'OPT_OUT']) {
        const lead = await write({ action: 'create', name: 'Synthetic suppression', email: `suppress-${response}@example.test` });
        await write({ action: 'schedule', leadId: lead.id, title: 'Pending manual stop test', dueAt: new Date().toISOString() });
        const before = await service.detail(owner.cookie, lead.id);
        const stop = { action: 'response', leadId: lead.id, response, expectedVersion: before.lead.version, idempotencyKey: randomUUID() };
        const result = await Promise.all([service.write(owner.cookie, stop), service.write(owner.cookie, stop)]);
        assert.equal(result.filter(r => r.replayed).length, 1);
        await service.read(owner.cookie);
        const after = await service.detail(owner.cookie, lead.id);
        assert.equal(after.lead.stopped, response); assert.ok(after.followups.every(f => f.status === 'CANCELLED'));
        assert.ok(after.activities.some(a => a.note.includes('dihentikan')));
        await assert.rejects(write({ action: 'stage', leadId: lead.id, stage: 'INTERESTED', expectedVersion: after.lead.version }));
        await assert.rejects(write({ action: 'schedule', leadId: lead.id, title: 'Denied', dueAt: new Date().toISOString() }));
        await assert.rejects(admin.query("INSERT INTO crm_followups(lead_id,owner_member_id,title,due_at) VALUES($1,$2,'Denied',now())", [lead.id, owner.id]));
        await admin.query('SELECT enroll_crm_workflow($1,$2)', [lead.id, owner.id]);
        assert.equal((await service.detail(owner.cookie, lead.id)).followups.length, before.followups.length);
      }
    });
    await t.test('failed opt-out audit rolls back suppression, cancellation and idempotency together', async () => {
      const lead = await write({ action: 'create', name: 'Synthetic atomic opt-out', email: 'atomic-optout@example.test' });
      const before = await service.detail(owner.cookie, lead.id), key = randomUUID();
      await admin.query("CREATE FUNCTION fail_daily_stop_fixture() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.kind='NOTE' THEN RAISE EXCEPTION 'Test stop audit failure'; END IF; RETURN NEW; END $$; CREATE TRIGGER fail_daily_stop_fixture BEFORE INSERT ON crm_activities FOR EACH ROW EXECUTE FUNCTION fail_daily_stop_fixture()");
      const stop = { action: 'response', leadId: lead.id, response: 'OPT_OUT', expectedVersion: before.lead.version, idempotencyKey: key };
      try {
        await assert.rejects(service.write(owner.cookie, stop));
        const after = await service.detail(owner.cookie, lead.id);
        assert.equal(after.lead.stopped, null); assert.ok(after.followups.every(f => f.status === 'PENDING'));
        assert.equal((await admin.query('SELECT count(*)::int AS n FROM crm_requests WHERE idempotency_key=$1', [key])).rows[0].n, 0);
      } finally { await admin.query('DROP TRIGGER fail_daily_stop_fixture ON crm_activities; DROP FUNCTION fail_daily_stop_fixture()'); }
      await service.write(owner.cookie, stop);
      assert.equal((await service.detail(owner.cookie, lead.id)).lead.stopped, 'OPT_OUT');
    });
    await t.test('daily configuration rollback preserves history; disable suppresses existing official runs', async () => {
      const old = await write({ action: 'create', name: 'Synthetic pinned daily', email: 'pinned-daily@example.test' });
      const oldDetail = await service.detail(owner.cookie, old.id);
      await programs.write(sa.cookie, { ...program, expectedVersion: 1, steps: [{ ...step, body: 'Changed test only' }], idempotencyKey: randomUUID() });
      assert.equal((await service.detail(owner.cookie, old.id)).followups[0].template_body, oldDetail.followups[0].template_body);
      await admin.query("CREATE FUNCTION fail_daily_program_fixture() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Test audit failure'; END $$; CREATE TRIGGER fail_daily_program_fixture BEFORE INSERT ON crm_daily_programs FOR EACH ROW EXECUTE FUNCTION fail_daily_program_fixture()");
      try {
        assert.equal((await call({ ...program, expectedVersion: 2, idempotencyKey: randomUUID() })).status, 503);
        assert.equal((await programs.read(sa.cookie)).programs.find(p => p.stage === 'PROSPECT')!.version, 2);
      } finally { await admin.query('DROP TRIGGER fail_daily_program_fixture ON crm_daily_programs; DROP FUNCTION fail_daily_program_fixture()'); }
      await programs.write(sa.cookie, { ...program, expectedVersion: 2, enabled: false, steps: [], idempotencyKey: randomUUID() });
      assert.equal((await service.detail(owner.cookie, old.id)).followups.every(f => !f.can_complete), true);
      await service.read(owner.cookie);
      assert.ok((await service.detail(owner.cookie, old.id)).followups.every(f => f.status === 'CANCELLED'));
    });
  } finally { await admin.query(dueDefinition); }
}
