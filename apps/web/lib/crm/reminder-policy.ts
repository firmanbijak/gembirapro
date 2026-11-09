import type { PoolClient } from 'pg';
import { verificationContactHash } from '../verification/service.ts';
import { CrmError, positiveVersion, shape, text } from './primitives.ts';
export type ReminderSettings = { id: string; version: number; enabled: boolean; time_zone: string; send_minute: number; quiet_start: number; quiet_end: number;
  subject: string; body: string; actor_member_id: string; reason: string; created_at: string };
export async function readReminderSettings(db: PoolClient): Promise<ReminderSettings | null> {
  return (await db.query<ReminderSettings>('SELECT *,created_at::text FROM crm_reminder_settings ORDER BY version DESC LIMIT 1')).rows[0] ?? null;
}
export function localReminderTime(now: Date, policy: Pick<ReminderSettings, 'time_zone' | 'send_minute' | 'quiet_start' | 'quiet_end'>) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: policy.time_zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const part = (name: string) => parts.find(p => p.type === name)!.value;
  const minute = Number(part('hour')) * 60 + Number(part('minute'));
  const quiet = policy.quiet_start < policy.quiet_end ? minute >= policy.quiet_start && minute < policy.quiet_end : minute >= policy.quiet_start || minute < policy.quiet_end;
  return { day: `${part('year')}-${part('month')}-${part('day')}`, allowed: !quiet && minute >= policy.send_minute };
}
export function validateReminderSettings(value: Record<string, unknown>) {
  shape(value, ['action', 'idempotencyKey', 'expectedVersion', 'enabled', 'timeZone', 'sendMinute', 'quietStart', 'quietEnd', 'subject', 'body', 'reason']);
  if (value.action !== 'reminderSettings' || typeof value.enabled !== 'boolean') throw new CrmError('INVALID_INPUT');
  const minutes = [value.sendMinute, value.quietStart, value.quietEnd];
  if (minutes.some(n => !Number.isSafeInteger(n) || Number(n) < 0 || Number(n) > 1439) || value.quietStart === value.quietEnd) throw new CrmError('INVALID_INPUT');
  const timeZone = text(value.timeZone, 100), subject = text(value.subject, 200), body = text(value.body, 4000);
  try { new Intl.DateTimeFormat('en', { timeZone }).format(); } catch { throw new CrmError('INVALID_INPUT'); }
  if (/[\x00-\x1f\x7f]/.test(subject) || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(body) || !body.includes('{dashboard}') || !body.includes('{activities}')
    || (body.match(/\{[^{}]+\}/g) ?? []).some(token => !['{member}', '{dashboard}', '{activities}'].includes(token))) throw new CrmError('INVALID_INPUT');
  const policy = { time_zone: timeZone, send_minute: Number(value.sendMinute), quiet_start: Number(value.quietStart), quiet_end: Number(value.quietEnd) };
  // A configured send time inside quiet hours would never be the intended schedule.
  const minute = policy.send_minute;
  if (policy.quiet_start < policy.quiet_end ? minute >= policy.quiet_start && minute < policy.quiet_end : minute >= policy.quiet_start || minute < policy.quiet_end) throw new CrmError('INVALID_INPUT');
  return { ...policy, subject, body, enabled: value.enabled, expectedVersion: value.expectedVersion === null ? null : positiveVersion(value.expectedVersion), reason: text(value.reason, 1000) };
}
export async function saveReminderSettings(db: PoolClient, actor: string, raw: Record<string, unknown>) {
  const value = validateReminderSettings(raw);
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended('crm-reminder-settings',0))");
  const current = await readReminderSettings(db);
  if ((current?.version ?? null) !== value.expectedVersion) throw new CrmError('CONFLICT');
  return (await db.query<{ id: string }>(`INSERT INTO crm_reminder_settings(version,enabled,time_zone,send_minute,quiet_start,quiet_end,subject,body,actor_member_id,reason)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`, [(current?.version ?? 0) + 1, value.enabled, value.time_zone, value.send_minute, value.quiet_start, value.quiet_end, value.subject, value.body, actor, value.reason])).rows[0];
}
export async function reminderPreference(db: PoolClient, owner: string, secret: string) {
  const row = (await db.query<{ enabled: boolean; current: boolean; email_hash: Buffer; email: string }>(`SELECT p.enabled,
    c.enabled AND p.credential_version=c.credential_version AND btrim(c.contact_verification_ref)<>'' AS current,p.email_hash,c.email
    FROM crm_reminder_preferences p JOIN login_credentials c ON c.member_id=p.member_id WHERE p.member_id=$1 ORDER BY p.version DESC LIMIT 1`, [owner])).rows[0];
  const policy = await readReminderSettings(db);
  return { enabled: !!row?.enabled && row.current && row.email_hash.equals(verificationContactHash(secret, 'email', row.email)),
    configured: !!policy?.enabled, timeZone: policy?.time_zone ?? null };
}
export async function saveReminderPreference(db: PoolClient, owner: string, raw: Record<string, unknown>, secret: string) {
  shape(raw, ['action', 'idempotencyKey', 'enabled']);
  if (typeof raw.enabled !== 'boolean') throw new CrmError('INVALID_INPUT');
  await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [`crm-reminder-member:${owner}`]);
  const credential = (await db.query<{ email: string; credential_version: string }>(`SELECT email,credential_version FROM login_credentials
    WHERE member_id=$1 AND enabled AND btrim(contact_verification_ref)<>'' FOR SHARE`, [owner])).rows[0];
  if (!credential) throw new CrmError('CONFLICT');
  return (await db.query<{ id: string }>(`INSERT INTO crm_reminder_preferences(member_id,version,enabled,credential_version,email_hash)
    SELECT $1,coalesce(max(version),0)+1,$2,$3,$4 FROM crm_reminder_preferences WHERE member_id=$1 RETURNING id`,
  [owner, raw.enabled, credential.credential_version, verificationContactHash(secret, 'email', credential.email)])).rows[0];
}
