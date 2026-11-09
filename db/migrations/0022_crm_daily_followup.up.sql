BEGIN;
-- Official programs reuse the existing versioned workflow engine, not a second scheduler.
CREATE TABLE crm_daily_programs (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 stage text NOT NULL CHECK(stage IN ('PROSPECT','CONTACTED','FOLLOW_UP','INTERESTED')),
 version integer NOT NULL CHECK(version>0),
 workflow_id bigint NOT NULL UNIQUE REFERENCES crm_workflow_versions(id) ON DELETE RESTRICT,
 actor_member_id bigint NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(stage,version)
);
ALTER TABLE crm_workflow_versions
 ADD COLUMN daily_program_id bigint REFERENCES crm_daily_programs(id) ON DELETE RESTRICT,
 ADD COLUMN daily_minute_utc integer CHECK(daily_minute_utc BETWEEN 0 AND 1439);
ALTER TABLE crm_workflow_steps ADD COLUMN material_body text CHECK(octet_length(material_body)<=4000),
 ADD COLUMN image_url text CHECK(image_url IS NULL OR octet_length(image_url)<=2000 AND image_url~'^https://'),
 ADD COLUMN video_url text CHECK(video_url IS NULL OR octet_length(video_url)<=2000 AND video_url~'^https://'),
 ADD COLUMN link_url text CHECK(link_url IS NULL OR octet_length(link_url)<=2000 AND link_url~'^https://');
CREATE INDEX crm_workflow_program_idx ON crm_workflow_versions(daily_program_id);
CREATE TABLE crm_contact_stops (
 lead_id bigint PRIMARY KEY, owner_member_id bigint NOT NULL,
 reason text NOT NULL CHECK(reason IN ('REJECTED','OPT_OUT')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(lead_id,owner_member_id) REFERENCES crm_leads(id,owner_member_id) ON DELETE RESTRICT
);
CREATE TABLE crm_daily_actions (
 lead_id bigint NOT NULL REFERENCES crm_leads(id) ON DELETE RESTRICT,
 activity_day date NOT NULL,
 followup_id bigint NOT NULL UNIQUE REFERENCES crm_followups(id) ON DELETE RESTRICT,
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(lead_id,activity_day)
);
-- Existing completions also count towards today's limit after migration.
INSERT INTO crm_daily_actions(lead_id,activity_day,followup_id,occurred_at)
 SELECT DISTINCT ON(lead_id,(completed_at AT TIME ZONE 'UTC')::date)
 lead_id,(completed_at AT TIME ZONE 'UTC')::date,id,completed_at FROM crm_followups
 WHERE status='DONE' ORDER BY lead_id,(completed_at AT TIME ZONE 'UTC')::date,completed_at,id;
CREATE FUNCTION crm_daily_day() RETURNS date LANGUAGE sql VOLATILE AS $$ SELECT (clock_timestamp() AT TIME ZONE 'UTC')::date $$;
CREATE FUNCTION guard_crm_daily_program() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM verification_superadmins s JOIN members m ON m.id=s.member_id
   WHERE s.member_id=NEW.actor_member_id AND s.enabled AND m.status='Aktif')
 OR NOT EXISTS(SELECT 1 FROM crm_workflow_versions w WHERE w.id=NEW.workflow_id
   AND w.owner_member_id=NEW.actor_member_id AND w.stage=NEW.stage AND w.daily_minute_utc IS NOT NULL)
 OR EXISTS(SELECT 1 FROM (
  SELECT *,delay_minutes-coalesce(lag(delay_minutes) OVER(ORDER BY position),0) AS gap FROM crm_workflow_steps WHERE workflow_id=NEW.workflow_id
 ) steps WHERE material_body IS NULL OR (btrim(material_body)='' AND image_url IS NULL AND video_url IS NULL AND link_url IS NULL)
   OR delay_minutes%1440<>0 OR (position>1 AND gap<1440))
 OR NEW.version<>(SELECT coalesce(max(version),0)+1 FROM crm_daily_programs WHERE stage=NEW.stage)
 THEN RAISE EXCEPTION 'Authorized consecutive official program required'; END IF;
 NEW.created_at:=clock_timestamp(); RETURN NEW;
END $$;
CREATE TRIGGER crm_daily_program_guard BEFORE INSERT ON crm_daily_programs FOR EACH ROW EXECUTE FUNCTION guard_crm_daily_program();
CREATE TRIGGER crm_daily_program_immutable BEFORE UPDATE OR DELETE ON crm_daily_programs FOR EACH ROW EXECUTE FUNCTION verification_immutable();
CREATE TRIGGER crm_contact_stop_immutable BEFORE UPDATE OR DELETE ON crm_contact_stops FOR EACH ROW EXECUTE FUNCTION verification_immutable();
CREATE TRIGGER crm_daily_action_immutable BEFORE UPDATE OR DELETE ON crm_daily_actions FOR EACH ROW EXECUTE FUNCTION verification_immutable();

CREATE FUNCTION crm_step_due(started timestamptz, delay integer, minute_utc integer) RETURNS timestamptz LANGUAGE sql IMMUTABLE AS $$
 SELECT CASE WHEN minute_utc IS NULL THEN started+make_interval(mins=>delay) ELSE
  ((started AT TIME ZONE 'UTC')::date+make_interval(mins=>minute_utc+delay)
   +CASE WHEN (started AT TIME ZONE 'UTC')::time>make_time(minute_utc/60,minute_utc%60,0) THEN interval '1 day' ELSE interval '0 days' END) AT TIME ZONE 'UTC' END
$$;
CREATE FUNCTION sync_crm_daily_program(owner bigint, target_stage text) RETURNS void LANGUAGE plpgsql AS $$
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
CREATE FUNCTION crm_program_allowed(workflow bigint) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT NOT EXISTS(SELECT 1 FROM crm_workflow_versions w LEFT JOIN crm_daily_programs origin ON origin.id=w.daily_program_id
  JOIN crm_daily_programs later ON later.stage=w.stage AND (origin.id IS NULL OR later.version>=origin.version)
  JOIN crm_workflow_versions config ON config.id=later.workflow_id
  WHERE w.id=workflow AND NOT config.enabled)
$$;
CREATE OR REPLACE FUNCTION crm_task_unblocked(task bigint) RETURNS boolean LANGUAGE sql VOLATILE AS $$
 SELECT EXISTS(SELECT 1 FROM crm_followups f JOIN crm_leads l ON l.id=f.lead_id
  LEFT JOIN crm_workflow_runs r ON r.id=f.workflow_run_id LEFT JOIN crm_workflow_steps s ON s.id=f.workflow_step_id
  WHERE f.id=task AND l.stage<>'REGISTERED'
  AND NOT EXISTS(SELECT 1 FROM crm_contact_stops WHERE lead_id=f.lead_id)
  AND NOT EXISTS(SELECT 1 FROM crm_daily_actions WHERE lead_id=f.lead_id AND activity_day=crm_daily_day())
  AND (f.workflow_run_id IS NULL OR r.status='ACTIVE' AND crm_program_allowed(r.workflow_id) AND NOT EXISTS(
   SELECT 1 FROM crm_followups previous JOIN crm_workflow_steps step ON step.id=previous.workflow_step_id
   WHERE previous.workflow_run_id=f.workflow_run_id AND step.position<s.position AND previous.status<>'DONE')))
$$;
CREATE OR REPLACE FUNCTION guard_crm_automation_task() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF TG_OP='UPDATE' THEN
  IF ROW(NEW.workflow_run_id,NEW.workflow_step_id) IS DISTINCT FROM ROW(OLD.workflow_run_id,OLD.workflow_step_id)
  THEN RAISE EXCEPTION 'Automation task identity is immutable'; END IF;
  IF NEW.status='DONE' AND OLD.status='PENDING' THEN
   PERFORM id FROM crm_leads WHERE id=NEW.lead_id FOR UPDATE;
   IF NEW.due_at>clock_timestamp() OR NOT crm_task_unblocked(OLD.id) THEN RAISE EXCEPTION 'Daily follow-up is not available'; END IF;
   INSERT INTO crm_daily_actions(lead_id,activity_day,followup_id) VALUES(NEW.lead_id,crm_daily_day(),NEW.id);
  END IF;
 ELSE
  IF EXISTS(SELECT 1 FROM crm_contact_stops WHERE lead_id=NEW.lead_id) THEN RAISE EXCEPTION 'Contact stopped'; END IF;
  IF NEW.workflow_run_id IS NOT NULL AND NOT EXISTS(
   SELECT 1 FROM crm_workflow_runs r JOIN crm_workflow_versions w ON w.id=r.workflow_id
    JOIN crm_workflow_steps s ON s.workflow_id=w.id JOIN crm_leads l ON l.id=r.lead_id
   WHERE r.id=NEW.workflow_run_id AND s.id=NEW.workflow_step_id AND r.owner_member_id=NEW.owner_member_id
    AND r.lead_id=NEW.lead_id AND r.status='ACTIVE' AND l.version=r.lead_version AND NEW.title=s.title
    AND NEW.due_at=crm_step_due(r.started_at,s.delay_minutes,w.daily_minute_utc))
  THEN RAISE EXCEPTION 'Automation task must match its workflow snapshot'; END IF;
 END IF; RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION enroll_crm_workflow(lead bigint, owner bigint) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE run bigint; target_stage text; BEGIN
 SELECT stage INTO target_stage FROM crm_leads WHERE id=lead AND owner_member_id=owner FOR UPDATE;
 IF target_stage='REGISTERED' OR EXISTS(SELECT 1 FROM crm_contact_stops WHERE lead_id=lead) THEN RETURN NULL; END IF;
 PERFORM sync_crm_daily_program(owner,target_stage);
 INSERT INTO crm_workflow_runs(lead_id,owner_member_id,lead_version,workflow_id,started_at)
  SELECT l.id,l.owner_member_id,l.version,w.id,l.updated_at FROM crm_leads l
   JOIN LATERAL(SELECT * FROM crm_workflow_versions WHERE owner_member_id=l.owner_member_id AND stage=l.stage ORDER BY version DESC LIMIT 1) w ON w.enabled
  WHERE l.id=lead AND l.owner_member_id=owner AND l.stage<>'REGISTERED'
  ON CONFLICT(lead_id,lead_version) DO NOTHING RETURNING id INTO run;
 IF run IS NOT NULL THEN INSERT INTO crm_followups(lead_id,owner_member_id,title,due_at,workflow_run_id,workflow_step_id)
  SELECT r.lead_id,r.owner_member_id,s.title,crm_step_due(r.started_at,s.delay_minutes,w.daily_minute_utc),r.id,s.id
  FROM crm_workflow_runs r JOIN crm_workflow_versions w ON w.id=r.workflow_id JOIN crm_workflow_steps s ON s.workflow_id=w.id
  WHERE r.id=run ORDER BY s.position; END IF;
 RETURN run;
END $$;
CREATE FUNCTION stop_crm_contact() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 PERFORM id FROM crm_leads WHERE id=NEW.lead_id AND owner_member_id=NEW.owner_member_id FOR UPDATE;
 NEW.created_at:=clock_timestamp();
 UPDATE crm_workflow_runs SET status='CANCELLED' WHERE lead_id=NEW.lead_id AND status='ACTIVE';
 UPDATE crm_followups SET status='CANCELLED' WHERE lead_id=NEW.lead_id AND status='PENDING';
 INSERT INTO crm_activities(lead_id,owner_member_id,kind,note) VALUES(NEW.lead_id,NEW.owner_member_id,'NOTE',
  CASE NEW.reason WHEN 'OPT_OUT' THEN 'Opt-out dicatat member; tindak lanjut dihentikan.' ELSE 'Penolakan dicatat member; tindak lanjut dihentikan.' END);
 RETURN NEW;
END $$;
CREATE TRIGGER crm_contact_stop BEFORE INSERT ON crm_contact_stops FOR EACH ROW EXECUTE FUNCTION stop_crm_contact();
COMMIT;
