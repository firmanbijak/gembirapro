import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { TestContext } from 'node:test';
import type pg from 'pg';
import { provisionLoginCredential, type createLoginService } from '../../lib/auth/service.ts';
import type { createMemberCrm } from '../../lib/crm/service.ts';
import { createCrmPrograms } from '../../lib/crm/programs.ts';

type Actor = { id: string; cookie: string; code: string };
export async function testBusinessFunnel(t: TestContext, input: { admin: pg.Client; pool: pg.Pool; service: ReturnType<typeof createMemberCrm>; auth: ReturnType<typeof createLoginService>; owner: Actor; other: Actor; sa: Actor }) {
  const { admin, pool, service, auth, owner, other, sa } = input, programs = createCrmPrograms(auth);
  const step = { title: 'Fixture training', body: 'Fixture only {nama_prospek}: {referral}', gapDays: 0, imageUrl: null, videoUrl: null, linkUrl: 'https://example.test/fixture', supportKind: 'TRAINING' };
  const write = (value: Record<string, unknown>, cookie = owner.cookie) => service.write(cookie, { ...value, idempotencyKey: randomUUID() });
  await t.test('six-stage official materials include Presenting, training/events and Duplication without enabling outbound', async () => {
    for (const stage of ['PRESENTING', 'REGISTERED']) {
      await programs.write(sa.cookie, { action: 'program', idempotencyKey: randomUUID(), stage, expectedVersion: (await programs.read(sa.cookie)).programs.find(p => p.stage === stage)?.version ?? null, enabled: true, minuteUtc: 0,
        steps: [step, { ...step, title: 'Fixture event', supportKind: 'EVENT', gapDays: 1 }], reason: 'Synthetic business funnel fixture' });
    }
    const materials = (await service.read(owner.cookie)).materials;
    assert.equal(materials.filter(m => m.stage === 'PRESENTING').length, 2);
    assert.ok(materials.some(m => m.stage === 'REGISTERED' && m.support_kind === 'EVENT'));
    await assert.rejects(programs.write(other.cookie, { action: 'program' }));
  });
  await t.test('Presenting enrolls existing engine once, preserves category and prevents cross-member edits', async () => {
    const lead = await write({ action: 'create', name: 'Fixture presenting', email: 'funnel-presenting@example.test' });
    const command = { action: 'stage', leadId: lead.id, stage: 'PRESENTING', expectedVersion: 1, idempotencyKey: randomUUID() };
    await Promise.all([service.write(owner.cookie, command), service.write(owner.cookie, command)]);
    const detail = await service.detail(owner.cookie, lead.id);
    assert.equal(detail.lead.stage, 'PRESENTING'); assert.equal(detail.followups.filter(f => f.status === 'PENDING').length, 2);
    assert.equal((await admin.query(`SELECT count(*)::int n FROM crm_workflow_runs r JOIN crm_workflow_versions w ON w.id=r.workflow_id WHERE r.lead_id=$1 AND w.stage='PRESENTING'`, [lead.id])).rows[0].n, 1);
    assert.equal((await admin.query(`SELECT s.support_kind FROM crm_workflow_runs r JOIN crm_workflow_steps s ON s.workflow_id=r.workflow_id JOIN crm_workflow_versions w ON w.id=r.workflow_id WHERE r.lead_id=$1 AND w.stage='PRESENTING' ORDER BY s.position`, [lead.id])).rows[0].support_kind, 'TRAINING');
    await assert.rejects(service.detail(other.cookie, lead.id));
    await write({ action: 'response', leadId: lead.id, expectedVersion: detail.lead.version, response: 'OPT_OUT' });
    assert.equal((await service.detail(owner.cookie, lead.id)).followups.every(f => f.status === 'CANCELLED'), true);
  });
  await t.test('new active member inherits same official business workflow without copying prospects or bypassing login', async () => {
    const member = (await admin.query("INSERT INTO members(status,sponsor_id) VALUES('Aktif',$1) RETURNING id", [owner.id])).rows[0];
    // The fixture credential is provisioned through the real server password service, never in production.
    const email = 'new-funnel-member@example.test', password = 'isolated-business-funnel-fixture-password';
    await provisionLoginCredential(pool, { memberId: member.id, email, password, contactVerificationRef: 'test-fixture-only', enabled: true }, 15);
    const login = await auth.login({ email, password }, null), cookie = login.cookie.name + '=' + login.cookie.value;
    try {
      const view = await service.read(cookie); assert.equal(view.leads.length, 0); assert.ok(view.materials.some(m => m.stage === 'REGISTERED'));
      const lead = await write({ action: 'create', name: 'New member owned lead', email: 'new-owner-prospect@example.test' }, cookie);
      await write({ action: 'stage', leadId: lead.id, stage: 'PRESENTING', expectedVersion: 1 }, cookie);
      assert.equal((await service.detail(cookie, lead.id)).followups.filter(f => f.status === 'PENDING').length, 2);
      await assert.rejects(service.detail(owner.cookie, lead.id));
    } finally { await auth.logout(cookie); }
  });
  await t.test('Duplication learning never re-enrolls registered leads; rollback refuses new funnel history', async () => {
    await service.read(owner.cookie);
    assert.equal((await admin.query("SELECT count(*)::int n FROM crm_workflow_runs r JOIN crm_leads l ON l.id=r.lead_id WHERE l.stage='REGISTERED' AND r.status='ACTIVE'")).rows[0].n, 0);
    const down = await readFile(path.resolve(import.meta.dirname, '../../../../db/migrations/0024_crm_business_funnel.down.sql'), 'utf8');
    await assert.rejects(admin.query(down)); await admin.query('ROLLBACK');
    assert.ok((await service.read(owner.cookie)).materials.length);
  });
}
