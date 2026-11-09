import type { createLoginService } from '../auth/service.ts';
import { LoginError } from '../auth/primitives.ts';
import { stages, supportKinds, type DailyStep, type LeadStage } from './contracts.ts';
import { CrmError, positiveVersion, shape, text } from './primitives.ts';
import { crmCommand } from './command.ts';
import { readReminderSettings, saveReminderSettings } from './reminder-policy.ts';

export function materialUrl(raw: unknown): string | null {
  if (raw === null || raw === '') return null;
  const value = text(raw, 2000);
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || !url.hostname.includes('.') || url.hostname.endsWith('.local')) throw new Error();
    return url.href;
  } catch { throw new CrmError('INVALID_INPUT'); }
}
export function validateProgram(value: Record<string, unknown>) {
  shape(value, ['action', 'idempotencyKey', 'stage', 'expectedVersion', 'enabled', 'minuteUtc', 'steps', 'reason']);
  if (value.action !== 'program' || !stages.includes(value.stage as LeadStage)
    || typeof value.enabled !== 'boolean' || !Number.isSafeInteger(value.minuteUtc) || Number(value.minuteUtc) < 0 || Number(value.minuteUtc) > 1439
    || !Array.isArray(value.steps) || value.steps.length > 20 || value.enabled && !value.steps.length) throw new CrmError('INVALID_INPUT');
  const steps: DailyStep[] = value.steps.map((raw: unknown, index) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new CrmError('INVALID_INPUT');
    const step = raw as Record<string, unknown>; shape(step, ['title', 'body', 'gapDays', 'imageUrl', 'videoUrl', 'linkUrl', ...('supportKind' in step ? ['supportKind'] : [])]);
    const supportKind = 'supportKind' in step ? step.supportKind : 'GENERAL';
    if (!supportKinds.includes(supportKind as typeof supportKinds[number])) throw new CrmError('INVALID_INPUT');
    if (!Number.isSafeInteger(step.gapDays) || Number(step.gapDays) < (index === 0 ? 0 : 1) || Number(step.gapDays) > 365) throw new CrmError('INVALID_INPUT');
    const body = text(step.body, 4000, false), imageUrl = materialUrl(step.imageUrl), videoUrl = materialUrl(step.videoUrl), linkUrl = materialUrl(step.linkUrl);
    if (!body && !imageUrl && !videoUrl && !linkUrl) throw new CrmError('INVALID_INPUT');
    return { supportKind: supportKind as typeof supportKinds[number], title: text(step.title, 200), body, gapDays: Number(step.gapDays), imageUrl, videoUrl, linkUrl };
  });
  return { stage: value.stage as LeadStage, expectedVersion: value.expectedVersion === null ? null : positiveVersion(value.expectedVersion),
    enabled: value.enabled, minuteUtc: Number(value.minuteUtc), steps, reason: text(value.reason, 1000) };
}
export type DailyProgram = { id: string; stage: LeadStage; version: number; enabled: boolean; minuteUtc: number;
  actor: string; created_at: string; reason: string; steps: DailyStep[] };
export function createCrmPrograms(auth: Pick<ReturnType<typeof createLoginService>, 'withSession'>) {
  const authorized = (actor: { role: string; freshMfa: boolean }) => {
    if (actor.role !== 'Superadmin' || !actor.freshMfa) throw new LoginError('FORBIDDEN');
  };
  return {
    async read(cookie: string | null) {
      return auth.withSession(cookie, async (db, actor) => {
        authorized(actor);
        const programs = (await db.query<DailyProgram>(`SELECT p.id,p.stage,p.version,w.enabled,w.daily_minute_utc AS "minuteUtc",
          m.member_code AS actor,p.created_at::text,w.reason,
          coalesce(jsonb_agg(jsonb_build_object('title',s.title,'body',s.material_body,'gapDays',s.gap,
            'imageUrl',s.image_url,'videoUrl',s.video_url,'linkUrl',s.link_url,'supportKind',s.support_kind) ORDER BY s.position) FILTER(WHERE s.id IS NOT NULL),'[]') AS steps
          FROM (SELECT DISTINCT ON(stage) * FROM crm_daily_programs ORDER BY stage,version DESC) p
          JOIN crm_workflow_versions w ON w.id=p.workflow_id JOIN members m ON m.id=p.actor_member_id
          LEFT JOIN LATERAL(SELECT *, (delay_minutes-coalesce(lag(delay_minutes) OVER(ORDER BY position),0))/1440 AS gap
            FROM crm_workflow_steps WHERE workflow_id=w.id) s ON true
          GROUP BY p.id,p.stage,p.version,w.enabled,w.daily_minute_utc,m.member_code,p.created_at,w.reason ORDER BY p.stage`)).rows;
        return { programs, reminderSettings: await readReminderSettings(db) };
      });
    },
    async write(cookie: string | null, raw: Record<string, unknown>) {
      return auth.withSession(cookie, async (db, actor) => {
        authorized(actor);
        return crmCommand(db, actor.memberId, raw, async () => {
          if (raw.action === 'reminderSettings') return saveReminderSettings(db, actor.memberId, raw);
          const value = validateProgram(raw);
          await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [`crm-program:${value.stage}`]);
          const head = (await db.query<{ version: number }>('SELECT version FROM crm_daily_programs WHERE stage=$1 ORDER BY version DESC LIMIT 1', [value.stage])).rows[0];
          if ((head?.version ?? null) !== value.expectedVersion) throw new CrmError('CONFLICT');
          await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [`crm-workflow:${actor.memberId}:${value.stage}`]);
          const workflow = (await db.query<{ id: string }>(`INSERT INTO crm_workflow_versions(owner_member_id,stage,version,enabled,reason,daily_minute_utc)
            SELECT $1,$2,coalesce(max(version),0)+1,$3,$4,$5 FROM crm_workflow_versions WHERE owner_member_id=$1 AND stage=$2 RETURNING id`,
          [actor.memberId, value.stage, value.enabled, value.reason, value.minuteUtc])).rows[0];
          let days = 0;
          for (const [index, step] of value.steps.entries()) {
            days += step.gapDays;
            await db.query(`INSERT INTO crm_workflow_steps(workflow_id,position,kind,title,delay_minutes,material_body,image_url,video_url,link_url,support_kind)
              VALUES($1,$2,'FOLLOW_UP',$3,$4,$5,$6,$7,$8,$9)`, [workflow.id, index + 1, step.title, days * 1440, step.body, step.imageUrl, step.videoUrl, step.linkUrl, step.supportKind ?? 'GENERAL']);
          }
          // The immutable program + workflow record is the audit: actor, version, reason, server time and full content.
          return (await db.query<{ id: string }>(`INSERT INTO crm_daily_programs(stage,version,workflow_id,actor_member_id)
            VALUES($1,$2,$3,$4) RETURNING id`, [value.stage, (head?.version ?? 0) + 1, workflow.id, actor.memberId])).rows[0];
        });
      });
    },
  };
}
