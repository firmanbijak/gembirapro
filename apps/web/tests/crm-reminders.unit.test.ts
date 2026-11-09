import assert from 'node:assert/strict';
import test from 'node:test';
import { localReminderTime, validateReminderSettings, type ReminderSettings } from '../lib/crm/reminder-policy.ts';
import { renderSmartReminder, unavailableReminderWhatsAppAdapter } from '../lib/crm/reminders.ts';
const settings = { action: 'reminderSettings', idempotencyKey: 'test', expectedVersion: null, enabled: true, timeZone: 'Asia/Jakarta',
  sendMinute: 540, quietStart: 1320, quietEnd: 480, subject: 'CRM HepiPro', body: '{member}\n{activities}\n{dashboard}', reason: 'Unit test only' };
const policy: ReminderSettings = { id: '1', version: 1, actor_member_id: '1', created_at: '', ...validateReminderSettings(settings) };
test('IANA timezone, day boundary, DST and quiet hours gate every reminder', () => {
  assert.deepEqual(localReminderTime(new Date('2026-01-01T02:00Z'), policy), { day: '2026-01-01', allowed: true });
  assert.deepEqual(localReminderTime(new Date('2026-01-01T17:00Z'), policy), { day: '2026-01-02', allowed: false });
  assert.equal(localReminderTime(new Date('2026-01-01T15:00Z'), policy).allowed, false);
  assert.equal(localReminderTime(new Date('2026-01-01T01:00Z'), policy).allowed, false);
  const ny = { ...policy, time_zone: 'America/New_York' };
  assert.equal(localReminderTime(new Date('2026-03-08T13:00Z'), ny).allowed, true);
  assert.equal(localReminderTime(new Date('2026-03-07T13:00Z'), ny).allowed, false);
});
test('settings whitelist, required safe template, valid schedule and no header injection', () => {
  for (const changed of [{ ...settings, timeZone: 'invalid/zone' }, { ...settings, quietStart: 480 }, { ...settings, sendMinute: 1380 },
    { ...settings, body: '{activities}' }, { ...settings, body: '{activities}{dashboard}{fake_emotion}' },
    { ...settings, subject: 'Test\r\nBcc: secret@example.test' }, { ...settings, destination: 'other@example.test' }]) assert.throws(() => validateReminderSettings(changed));
});
test('summary uses only real due tasks, safe personal drafts and dashboard fallback on ambiguous permission/content', () => {
  const task = { id: '1', lead_id: '2', name: 'Test name', stage: 'CONTACTED' as const, body: 'Halo {nama_prospek}, {nama_sponsor}: {referral}', permitted: true, image_url: null, video_url: null, link_url: null };
  const member = { code: 'HP001', name: 'Test sponsor' }, dashboard = 'https://hepipro.test/dashboard/crm';
  const ready = renderSmartReminder(policy, member, [task], dashboard);
  assert.equal(ready.count, 1); assert.ok(ready.text.includes('Halo Test name, Test sponsor')); assert.ok(ready.text.includes('sudah jatuh tempo'));
  for (const changed of [{ ...task, permitted: false }, { ...task, body: null }, { ...task, body: 'Tebakan {emosi}' }, { ...task, name: '' }]) {
    const generic = renderSmartReminder(policy, member, [changed], dashboard);
    assert.equal(generic.count, 0); assert.ok(!generic.text.includes('Test name')); assert.ok(generic.text.includes(dashboard));
  }
});
test('WhatsApp reminder adapter cannot send automatically', async () => {
  await assert.rejects(unavailableReminderWhatsAppAdapter.send({ destination: 'not-a-real-recipient', subject: 'Test', text: 'Test', signal: new AbortController().signal }));
});
