BEGIN;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM crm_leads WHERE stage='PRESENTING')
 OR EXISTS(SELECT 1 FROM crm_activities WHERE from_stage='PRESENTING' OR to_stage='PRESENTING')
 OR EXISTS(SELECT 1 FROM crm_workflow_versions WHERE stage IN('PRESENTING','REGISTERED'))
 OR EXISTS(SELECT 1 FROM crm_workflow_steps WHERE support_kind<>'GENERAL')
 THEN RAISE EXCEPTION 'Rollback refused: business funnel or learning history exists'; END IF;
END $$;
CREATE OR REPLACE FUNCTION sync_crm_daily_program(owner bigint, target_stage text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE p record; w bigint; BEGIN
 -- Same advisory key as the existing member workflow editor.
 IF NOT pg_try_advisory_xact_lock(hashtextextended('crm-workflow:'||owner||':'||target_stage,0)) THEN RETURN; END IF;
 SELECT d.*,v.enabled,v.daily_minute_utc,v.reason INTO p FROM crm_daily_programs d
  JOIN crm_workflow_versions v ON v.id=d.workflow_id WHERE d.stage=target_stage ORDER BY d.version DESC LIMIT 1;
 IF NOT FOUND OR EXISTS(SELECT 1 FROM crm_workflow_versions WHERE owner_member_id=owner AND stage=target_stage AND daily_program_id=p.id) THEN RETURN; END IF;
 INSERT INTO crm_workflow_versions(owner_member_id,stage,version,enabled,reason,daily_program_id,daily_minute_utc)
  SELECT owner,target_stage,coalesce(max(version),0)+1,p.enabled,p.reason,p.id,p.daily_minute_utc
  FROM crm_workflow_versions WHERE owner_member_id=owner AND stage=target_stage RETURNING id INTO w;
 INSERT INTO crm_workflow_steps(workflow_id,position,kind,title,delay_minutes,template_id,material_body,image_url,video_url,link_url)
  SELECT w,position,kind,title,delay_minutes,NULL,material_body,image_url,video_url,link_url FROM crm_workflow_steps WHERE workflow_id=p.workflow_id ORDER BY position;
END $$;

ALTER TABLE crm_workflow_steps DROP COLUMN support_kind;
ALTER TABLE crm_daily_programs DROP CONSTRAINT crm_daily_programs_stage_check;
ALTER TABLE crm_daily_programs ADD CONSTRAINT crm_daily_programs_stage_check CHECK(stage IN ('PROSPECT','CONTACTED','FOLLOW_UP','INTERESTED'));
ALTER TABLE crm_workflow_versions DROP CONSTRAINT crm_workflow_versions_stage_check;
ALTER TABLE crm_workflow_versions ADD CONSTRAINT crm_workflow_versions_stage_check CHECK(stage IN ('PROSPECT','CONTACTED','FOLLOW_UP','INTERESTED'));
ALTER TABLE crm_leads DROP CONSTRAINT crm_leads_stage_check;
ALTER TABLE crm_leads ADD CONSTRAINT crm_leads_stage_check CHECK(stage IN ('PROSPECT','CONTACTED','FOLLOW_UP','INTERESTED','REGISTERED'));
COMMIT;
