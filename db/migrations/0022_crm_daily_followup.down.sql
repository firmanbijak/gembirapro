BEGIN;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM crm_daily_programs) OR EXISTS(SELECT 1 FROM crm_contact_stops) OR EXISTS(SELECT 1 FROM crm_daily_actions)
 THEN RAISE EXCEPTION 'Rollback refused: daily CRM audit/history exists'; END IF;
END $$;
DROP TRIGGER crm_contact_stop ON crm_contact_stops;
DROP FUNCTION stop_crm_contact();
CREATE OR REPLACE FUNCTION crm_task_unblocked(task bigint) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT 1 FROM crm_followups f LEFT JOIN crm_workflow_runs r ON r.id=f.workflow_run_id
  LEFT JOIN crm_workflow_steps s ON s.id=f.workflow_step_id WHERE f.id=task AND
   (f.workflow_run_id IS NULL OR r.status='ACTIVE' AND NOT EXISTS(
    SELECT 1 FROM crm_followups previous JOIN crm_workflow_steps step ON step.id=previous.workflow_step_id
    WHERE previous.workflow_run_id=f.workflow_run_id AND step.position<s.position AND previous.status<>'DONE')));
$$;
CREATE OR REPLACE FUNCTION guard_crm_automation_task() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF TG_OP='UPDATE' THEN
  IF ROW(NEW.workflow_run_id,NEW.workflow_step_id) IS DISTINCT FROM ROW(OLD.workflow_run_id,OLD.workflow_step_id)
  THEN RAISE EXCEPTION 'Automation task identity is immutable'; END IF;
  IF NEW.workflow_run_id IS NOT NULL AND NEW.status='DONE'
    AND (NEW.due_at>clock_timestamp() OR NOT crm_task_unblocked(OLD.id))
  THEN RAISE EXCEPTION 'Complete earlier workflow tasks and wait until due'; END IF;
 ELSIF NEW.workflow_run_id IS NOT NULL AND NOT EXISTS(
  SELECT 1 FROM crm_workflow_runs r JOIN crm_workflow_steps s ON s.workflow_id=r.workflow_id
   JOIN crm_leads l ON l.id=r.lead_id WHERE r.id=NEW.workflow_run_id AND s.id=NEW.workflow_step_id
    AND r.owner_member_id=NEW.owner_member_id AND r.lead_id=NEW.lead_id AND r.status='ACTIVE'
    AND l.version=r.lead_version AND NEW.title=s.title
    AND NEW.due_at=r.started_at+make_interval(mins=>s.delay_minutes))
 THEN RAISE EXCEPTION 'Automation task must match its workflow snapshot'; END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION enroll_crm_workflow(lead bigint, owner bigint) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE run bigint; BEGIN
 PERFORM id FROM crm_leads WHERE id=lead AND owner_member_id=owner FOR UPDATE;
 INSERT INTO crm_workflow_runs(lead_id,owner_member_id,lead_version,workflow_id,started_at)
  SELECT l.id,l.owner_member_id,l.version,w.id,l.updated_at FROM crm_leads l
   JOIN LATERAL(SELECT * FROM crm_workflow_versions WHERE owner_member_id=l.owner_member_id AND stage=l.stage ORDER BY version DESC LIMIT 1) w ON w.enabled
  WHERE l.id=lead AND l.owner_member_id=owner AND l.stage<>'REGISTERED'
  ON CONFLICT(lead_id,lead_version) DO NOTHING RETURNING id INTO run;
 IF run IS NOT NULL THEN INSERT INTO crm_followups(lead_id,owner_member_id,title,due_at,workflow_run_id,workflow_step_id)
  SELECT r.lead_id,r.owner_member_id,s.title,r.started_at+make_interval(mins=>s.delay_minutes),r.id,s.id
   FROM crm_workflow_runs r JOIN crm_workflow_steps s ON s.workflow_id=r.workflow_id WHERE r.id=run ORDER BY s.position; END IF;
 RETURN run;
END $$;
DROP FUNCTION sync_crm_daily_program(bigint,text);
DROP FUNCTION crm_program_allowed(bigint);
DROP FUNCTION crm_step_due(timestamptz,integer,integer);
DROP FUNCTION crm_daily_day();
ALTER TABLE crm_workflow_versions DROP COLUMN daily_program_id, DROP COLUMN daily_minute_utc;
ALTER TABLE crm_workflow_steps DROP COLUMN material_body,DROP COLUMN image_url,DROP COLUMN video_url,DROP COLUMN link_url;
DROP TABLE crm_daily_actions;
DROP TABLE crm_contact_stops;
DROP TABLE crm_daily_programs;
DROP FUNCTION guard_crm_daily_program();
COMMIT;
