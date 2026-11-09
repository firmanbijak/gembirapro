BEGIN;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM crm_workflow_versions) OR EXISTS(SELECT 1 FROM crm_workflow_runs)
 THEN RAISE EXCEPTION 'Rollback refused: CRM automation history exists'; END IF;
END $$;
DROP TRIGGER crm_automation_stage ON crm_leads;
DROP TRIGGER crm_workflow_new_lead ON crm_leads;
DROP TRIGGER crm_workflow_advance ON crm_followups;
DROP TRIGGER crm_automation_task_guard ON crm_followups;
DROP FUNCTION crm_stage_automation();
DROP FUNCTION enroll_crm_workflow(bigint,bigint);
DROP FUNCTION advance_crm_workflow();
DROP FUNCTION guard_crm_automation_task();
DROP FUNCTION crm_task_unblocked(bigint);
ALTER TABLE crm_followups DROP COLUMN workflow_run_id, DROP COLUMN workflow_step_id;
DROP TABLE crm_workflow_events;
DROP TABLE crm_workflow_runs;
DROP TABLE crm_workflow_steps;
DROP TABLE crm_workflow_versions;
DROP FUNCTION guard_crm_workflow_version();
DROP FUNCTION validate_crm_workflow();
DROP FUNCTION guard_crm_workflow_step();
DROP FUNCTION guard_crm_workflow_run();
DROP FUNCTION audit_crm_workflow_run();
COMMIT;
