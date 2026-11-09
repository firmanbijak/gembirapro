import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import { email, text, shape, positiveVersion, requestHash } from '../lib/crm/primitives.ts';
import { renderTemplate, stages, stageLabels } from '../lib/crm/contracts.ts';
import { verificationContactHash } from '../lib/verification/service.ts';
import { validateWorkflow } from '../lib/crm/automation.ts';
import { validateProgram, materialUrl } from '../lib/crm/programs.ts';
import { crmChannelAvailable, manualCrmAdapter, manualMessageText } from '../lib/crm/channels.ts';

test('CRM preserves local Email identity and rejects malformed/oversize input', () => {
  assert.equal(email('CaseSensitive@EXAMPLE.TEST'), 'CaseSensitive@example.test');
  for (const value of ['', 'no-at', 'a@example.test\nBcc:x@y.test', null]) assert.throws(() => email(value));
  assert.throws(() => text('é'.repeat(101), 200));
  assert.throws(() => text('secret\0input', 200));
  assert.throws(() => positiveVersion('1'));
  assert.throws(() => positiveVersion(0));
});
test('CRM commands reject injected ownership/status fields and keep request integrity', () => {
  shape({ name: 'A', email: 'a@example.test' }, ['email', 'name']);
  assert.throws(() => shape({ name: 'A', ownerId: '2' }, ['name']));
  assert.ok(!requestHash({ stage: 'CONTACTED' }).equals(requestHash({ stage: 'REGISTERED' })));
  assert.deepEqual(stages.map(s => stageLabels[s]), ['Prospecting','Inviting','Presenting','Follow-Up','Closing','Duplication']);
});
test('template renders personal referral without inventing text, rates or recipients', () => {
  assert.equal(renderTemplate('Lihat {referral} · {referral}', 'HP001'), 'Lihat https://hepipro.com/hp001 · https://hepipro.com/hp001');
  assert.equal(renderTemplate('Draf milik member', 'HP001'), 'Draf milik member');
});
test('contact fingerprint is stable and channel/secret/local-part scoped', () => {
  const secret = randomBytes(48).toString('hex');
  assert.ok(verificationContactHash(secret, 'email', 'Case@EXAMPLE.TEST').equals(verificationContactHash(secret, 'email', 'Case@example.test')));
  assert.ok(!verificationContactHash(secret, 'email', 'Case@example.test').equals(verificationContactHash(secret, 'email', 'case@example.test')));
  assert.ok(!verificationContactHash(secret, 'email', 'Case@example.test').equals(verificationContactHash('x'.repeat(64), 'email', 'Case@example.test')));
  assert.throws(() => verificationContactHash('short', 'email', 'a@example.test'));
});
test('workflow requires explicit ordered delays and owned-template references, without default cadence', () => {
  const value = { action: 'workflow', idempotencyKey: 'test', stage: 'PROSPECT', expectedVersion: null, enabled: true,
    reason: 'Test configuration', steps: [{ kind: 'FOLLOW_UP', title: 'Test follow-up', delayMinutes: 0, templateId: null },
      { kind: 'EDUCATION', title: 'Test education', delayMinutes: 60, templateId: '1' }] };
  assert.equal(validateWorkflow(value).steps[1].delayMinutes, 60);
  for (const changed of [{ ...value, steps: [] }, { ...value, stage: 'REGISTERED' }, { ...value, sendEmail: true },
    { ...value, steps: [{ ...value.steps[0], delayMinutes: -1 }] },
    { ...value, steps: [{ ...value.steps[0], delayMinutes: '60' }] },
    { ...value, steps: [{ ...value.steps[0], delayMinutes: 0.5 }] },
    { ...value, steps: [{ ...value.steps[0], delayMinutes: 60 }, { ...value.steps[1], delayMinutes: 0 }] },
    { ...value, steps: [{ ...value.steps[1], templateId: null }] },
    { ...value, steps: [{ ...value.steps[0], ownerId: '2' }] },
    { ...value, steps: Array.from({ length: 21 }, () => value.steps[0]) }]) assert.throws(() => validateWorkflow(changed));
  assert.equal(validateWorkflow({ ...value, enabled: false, steps: [] }).steps.length, 0);
});
test('idempotency canonicalizes nested workflow keys but preserves ordered steps', () => {
  const a = { steps: [{ title: 'First', delay: 0 }, { title: 'Second', delay: 10 }], action: 'workflow' };
  assert.ok(requestHash(a).equals(requestHash({ action: 'workflow', steps: [{ delay: 0, title: 'First' }, { delay: 10, title: 'Second' }] })));
  assert.ok(!requestHash(a).equals(requestHash({ ...a, steps: [...a.steps].reverse() })));
});
test('daily program supports media, safe links, ordered daily gaps and strict commands', () => {
  const step = { title: 'Test-only', body: 'Hello {nama_prospek}, {nama_sponsor}: {referral}', gapDays: 0, imageUrl: null, videoUrl: null, linkUrl: null };
  const value = { action: 'program', idempotencyKey: 'test', stage: 'PROSPECT', expectedVersion: null, enabled: true, minuteUtc: 60, reason: 'Test only', steps: [step, { ...step, gapDays: 1 }] };
  assert.equal(validateProgram(value).steps[1].gapDays, 1);
  for (const changed of [{ ...value, minuteUtc: 1440 }, { ...value, minuteUtc: '60' }, { ...value, steps: [step, step] },
    { ...value, steps: [{ ...step, body: '' }] }, { ...value, stage: 'INVALID' }, { ...value, sendWhatsapp: true },
    { ...value, steps: [{ ...step, gapDays: -1 }] }, { ...value, steps: Array(21).fill(step) }]) assert.throws(() => validateProgram(changed));
  assert.equal(validateProgram({ ...value, steps: [{ ...step, body: '', videoUrl: 'https://media.example.test/lesson.mp4' }] }).steps[0].body, '');
  for (const url of ['javascript:alert(1)', 'data:image/svg+xml,x', 'http://example.test', 'https://user:secret@example.test', 'https://localhost']) assert.throws(() => materialUrl(url));
  assert.equal(materialUrl('https://example.test/guide'), 'https://example.test/guide');
  assert.equal(renderTemplate('{nama_prospek} / {nama_sponsor} / {referral}', 'HP001', 'Prospect {referral}', 'Sponsor'), 'Prospect {referral} / Sponsor / https://hepipro.com/hp001');
});
test('only manual channel is available; preparing a message does not claim delivery', () => {
  assert.equal(crmChannelAvailable('email'), false); assert.equal(crmChannelAvailable('whatsapp'), false);
  assert.equal(crmChannelAvailable('manual'), true);
  const message = { text: 'Test only', imageUrl: null, videoUrl: null, linkUrl: null };
  assert.deepEqual(manualCrmAdapter.prepare(message), message);
  assert.equal(manualMessageText({ ...message, videoUrl: 'https://example.test/video' }), 'Test only\nhttps://example.test/video');
});

test('six-stage programs support training/events and post-registration learning without changing conversion guards', () => {
  const value = { action: 'program', idempotencyKey: 'test', stage: 'PRESENTING', expectedVersion: null, enabled: true, minuteUtc: 0, reason: 'Fixture', steps: [{title:'Fixture',body:'Fixture content',gapDays:0,imageUrl:null,videoUrl:null,linkUrl:null,supportKind:'TRAINING'}] };
  assert.equal(validateProgram(value).steps[0].supportKind, 'TRAINING');
  assert.equal(validateProgram({...value,stage:'REGISTERED'}).stage, 'REGISTERED');
  assert.throws(() => validateProgram({...value,steps:[{...value.steps[0],supportKind:'UNKNOWN'}]}));
  const {supportKind: omitted,...legacy}=value.steps[0];void omitted;
  assert.equal(validateProgram({...value,steps:[legacy]}).steps[0].supportKind, 'GENERAL');
});
