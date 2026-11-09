import type { PoolClient } from 'pg';
import { validId } from '../vouchers/purchase-primitives.ts';
import { stages, automationKinds, type LeadStage, type WorkflowStepInput } from './contracts.ts';
import { CrmError, positiveVersion, shape, text } from './primitives.ts';

export function validateWorkflow(value: Record<string, unknown>) {
  shape(value, ['action', 'idempotencyKey', 'stage', 'expectedVersion', 'enabled', 'steps', 'reason']);
  if (!stages.includes(value.stage as LeadStage) || value.stage === 'REGISTERED' || typeof value.enabled !== 'boolean'
    || !Array.isArray(value.steps) || value.steps.length > 20 || value.enabled && !value.steps.length) throw new CrmError('INVALID_INPUT');
  const expectedVersion = value.expectedVersion === null ? null : positiveVersion(value.expectedVersion);
  let previousDelay = 0;
  const steps: WorkflowStepInput[] = value.steps.map((raw: unknown) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new CrmError('INVALID_INPUT');
    const step = raw as Record<string, unknown>; shape(step, ['kind', 'title', 'delayMinutes', 'templateId']);
    if (!automationKinds.includes(step.kind as WorkflowStepInput['kind']) || typeof step.delayMinutes !== 'number'
      || !Number.isSafeInteger(step.delayMinutes) || step.delayMinutes < previousDelay || step.delayMinutes > 2147483647
      || (step.kind === 'FOLLOW_UP' ? step.templateId !== null : !validId(step.templateId))) throw new CrmError('INVALID_INPUT');
    previousDelay = step.delayMinutes;
    return { kind: step.kind as WorkflowStepInput['kind'], title: text(step.title, 200), delayMinutes: step.delayMinutes, templateId: step.templateId as string | null };
  });
  return { stage: value.stage as Exclude<LeadStage, 'REGISTERED'>, enabled: value.enabled, expectedVersion, steps, reason: text(value.reason, 1000) };
}

export async function saveWorkflow(db: PoolClient, owner: string, raw: Record<string, unknown>) {
  const value = validateWorkflow(raw);
  if ((await db.query('SELECT id FROM crm_daily_programs WHERE stage=$1 LIMIT 1', [value.stage])).rowCount) throw new CrmError('CONFLICT');
  await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [`crm-workflow:${owner}:${value.stage}`]);
  const head = (await db.query<{ version: number }>('SELECT version FROM crm_workflow_versions WHERE owner_member_id=$1 AND stage=$2 ORDER BY version DESC LIMIT 1', [owner, value.stage])).rows[0];
  if ((head?.version ?? null) !== value.expectedVersion) throw new CrmError('CONFLICT');
  for (const step of value.steps) {
    if (step.templateId === null) continue;
    const template = (await db.query<{ kind: string }>('SELECT kind FROM crm_message_templates WHERE id=$1 AND owner_member_id=$2', [step.templateId, owner])).rows[0];
    if (!template || (step.kind === 'SHARING' ? template.kind !== 'SHARING' : !['EDUCATION', 'NURTURING'].includes(template.kind))) throw new CrmError('INVALID_INPUT');
  }
  const workflow = (await db.query<{ id: string }>(`INSERT INTO crm_workflow_versions(owner_member_id,stage,version,enabled,reason)
    VALUES($1,$2,$3,$4,$5) RETURNING id`, [owner, value.stage, (head?.version ?? 0) + 1, value.enabled, value.reason])).rows[0];
  for (const [index, step] of value.steps.entries()) {
    await db.query('INSERT INTO crm_workflow_steps(workflow_id,position,kind,title,delay_minutes,template_id) VALUES($1,$2,$3,$4,$5,$6)',
      [workflow.id, index + 1, step.kind, step.title, step.delayMinutes, step.templateId]);
  }
  if (!value.enabled) {
    // Same lead → run → task lock order as pipeline changes and registration conversion.
    await db.query(`SELECT l.id FROM crm_leads l WHERE l.owner_member_id=$1 AND EXISTS(
      SELECT 1 FROM crm_workflow_runs r JOIN crm_workflow_versions w ON w.id=r.workflow_id
      WHERE r.lead_id=l.id AND r.status='ACTIVE' AND w.stage=$2) ORDER BY l.id FOR UPDATE`, [owner, value.stage]);
    await db.query(`UPDATE crm_workflow_runs r SET status='CANCELLED' FROM crm_workflow_versions w
      WHERE r.workflow_id=w.id AND r.owner_member_id=$1 AND w.stage=$2 AND r.status='ACTIVE'`, [owner, value.stage]);
  }
  return workflow;
}

export async function syncMemberAutomation(db: PoolClient, owner: string) {
  // Backfill only unprocessed current stage entries, at most 25 per refresh. New entries use the DB trigger.
  await db.query(`WITH candidates AS (
    SELECT l.id FROM crm_leads l WHERE
      (coalesce((SELECT w.enabled FROM crm_daily_programs p JOIN crm_workflow_versions w ON w.id=p.workflow_id WHERE p.stage=l.stage ORDER BY p.version DESC LIMIT 1),
      (SELECT enabled FROM crm_workflow_versions WHERE owner_member_id=l.owner_member_id AND stage=l.stage ORDER BY version DESC LIMIT 1),false))
      AND l.owner_member_id=$1 AND l.stage<>'REGISTERED' AND NOT EXISTS(SELECT 1 FROM crm_contact_stops WHERE lead_id=l.id)
      AND NOT EXISTS(SELECT 1 FROM crm_workflow_runs r WHERE r.lead_id=l.id AND r.lead_version=l.version)
    ORDER BY l.id LIMIT 25 FOR UPDATE OF l SKIP LOCKED
  ) SELECT enroll_crm_workflow(id,$1) FROM candidates`, [owner]);
  await db.query(`WITH candidates AS(SELECT l.id FROM crm_leads l WHERE l.owner_member_id=$1 AND EXISTS(
    SELECT 1 FROM crm_workflow_runs r WHERE r.lead_id=l.id AND r.status='ACTIVE' AND NOT crm_program_allowed(r.workflow_id))
    ORDER BY l.id LIMIT 25 FOR UPDATE SKIP LOCKED)
    UPDATE crm_workflow_runs SET status='CANCELLED' WHERE lead_id IN(SELECT id FROM candidates) AND status='ACTIVE' AND NOT crm_program_allowed(workflow_id)`, [owner]);
}

export type WorkflowView = { id: string; stage: LeadStage; version: number; enabled: boolean; created_at: string;
  steps: (WorkflowStepInput & { templateTitle: string | null; templateBody: string | null })[] };
export async function readAutomation(db: PoolClient, owner: string) {
  const workflows = (await db.query<WorkflowView>(`SELECT w.id,w.stage,w.version,w.enabled,w.created_at::text,
    coalesce(jsonb_agg(jsonb_build_object('kind',s.kind,'title',s.title,'delayMinutes',s.delay_minutes,'templateId',s.template_id::text,
      'templateTitle',t.title,'templateBody',t.body) ORDER BY s.position) FILTER(WHERE s.id IS NOT NULL),'[]') AS steps
    FROM (SELECT DISTINCT ON(stage) * FROM crm_workflow_versions WHERE owner_member_id=$1 ORDER BY stage,version DESC) w
    LEFT JOIN crm_workflow_steps s ON s.workflow_id=w.id LEFT JOIN crm_message_templates t ON t.id=s.template_id
    GROUP BY w.id,w.stage,w.version,w.enabled,w.created_at ORDER BY w.stage`, [owner])).rows;
  const runs = (await db.query<{ active: string; completed: string; cancelled: string }>(`SELECT
    count(*) FILTER(WHERE status='ACTIVE')::text AS active,count(*) FILTER(WHERE status='COMPLETED')::text AS completed,
    count(*) FILTER(WHERE status='CANCELLED')::text AS cancelled FROM crm_workflow_runs WHERE owner_member_id=$1`, [owner])).rows[0];
  const completedTasks = (await db.query<{ total: string }>("SELECT count(*)::text AS total FROM crm_followups WHERE owner_member_id=$1 AND status='DONE'", [owner])).rows[0].total;
  const notes = (await db.query<{ total: string }>("SELECT count(*)::text AS total FROM crm_activities WHERE owner_member_id=$1 AND kind='NOTE'", [owner])).rows[0].total;
  const managedStages = (await db.query<{ stage: LeadStage }>('SELECT DISTINCT stage FROM crm_daily_programs')).rows.map(r => r.stage);
  return { workflows, runs, completedTasks, notes, managedStages };
}
