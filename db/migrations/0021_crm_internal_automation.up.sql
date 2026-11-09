BEGIN;
-- No cadence, message or official material is seeded. Each member configures their own workflow.
CREATE TABLE crm_workflow_versions (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 owner_member_id bigint NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
 stage text NOT NULL CHECK(stage IN ('PROSPECT','CONTACTED','FOLLOW_UP','INTERESTED')),
 version integer NOT NULL CHECK(version>0), enabled boolean NOT NULL,
 reason text NOT NULL CHECK(octet_length(btrim(reason)) BETWEEN 1 AND 1000),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(owner_member_id,stage,version), UNIQUE(id,owner_member_id)
);
CREATE TABLE crm_workflow_steps (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 workflow_id bigint NOT NULL REFERENCES crm_workflow_versions(id) ON DELETE RESTRICT,
 position integer NOT NULL CHECK(position BETWEEN 1 AND 20),
 kind text NOT NULL CHECK(kind IN ('FOLLOW_UP','EDUCATION','SHARING')),
 title text NOT NULL CHECK(octet_length(btrim(title)) BETWEEN 1 AND 200),
 delay_minutes integer NOT NULL CHECK(delay_minutes>=0),
 template_id bigint REFERENCES crm_message_templates(id) ON DELETE RESTRICT,
 UNIQUE(workflow_id,position), UNIQUE(id,workflow_id),
 CHECK((kind='FOLLOW_UP')=(template_id IS NULL))
);
CREATE TABLE crm_workflow_runs (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 lead_id bigint NOT NULL, owner_member_id bigint NOT NULL,
 lead_version integer NOT NULL CHECK(lead_version>0),
 workflow_id bigint NOT NULL,
 status text NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','COMPLETED','CANCELLED')),
 started_at timestamptz NOT NULL, ended_at timestamptz,
 FOREIGN KEY(lead_id,owner_member_id) REFERENCES crm_leads(id,owner_member_id) ON DELETE RESTRICT,
 FOREIGN KEY(workflow_id,owner_member_id) REFERENCES crm_workflow_versions(id,owner_member_id) ON DELETE RESTRICT,
 UNIQUE(lead_id,lead_version), CHECK((status='ACTIVE')=(ended_at IS NULL))
);
CREATE INDEX crm_workflow_runs_owner_idx ON crm_workflow_runs(owner_member_id,status,id DESC);
CREATE INDEX crm_workflow_runs_workflow_idx ON crm_workflow_runs(workflow_id);
CREATE TABLE crm_workflow_events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 run_id bigint NOT NULL REFERENCES crm_workflow_runs(id) ON DELETE RESTRICT,
 event text NOT NULL CHECK(event IN ('STARTED','COMPLETED','CANCELLED')),
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(run_id,event)
);
ALTER TABLE crm_followups ADD COLUMN workflow_run_id bigint REFERENCES crm_workflow_runs(id) ON DELETE RESTRICT,
 ADD COLUMN workflow_step_id bigint REFERENCES crm_workflow_steps(id) ON DELETE RESTRICT,
 ADD CONSTRAINT crm_followups_workflow_pair CHECK((workflow_run_id IS NULL)=(workflow_step_id IS NULL)),
 ADD CONSTRAINT crm_followups_automation_unique UNIQUE(workflow_run_id,workflow_step_id);

CREATE FUNCTION guard_crm_workflow_version() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 PERFORM id FROM members WHERE id=NEW.owner_member_id AND status='Aktif' FOR SHARE;
 IF NOT FOUND OR NEW.version<>(SELECT coalesce(max(version),0)+1 FROM crm_workflow_versions WHERE owner_member_id=NEW.owner_member_id AND stage=NEW.stage)
 THEN RAISE EXCEPTION 'Active owner and consecutive workflow version required'; END IF;
 NEW.created_at:=clock_timestamp(); RETURN NEW;
END $$;
CREATE TRIGGER crm_workflow_version_guard BEFORE INSERT ON crm_workflow_versions FOR EACH ROW EXECUTE FUNCTION guard_crm_workflow_version();
CREATE FUNCTION validate_crm_workflow() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE n integer; BEGIN
 SELECT count(*) INTO n FROM crm_workflow_steps WHERE workflow_id=NEW.id;
 IF (NEW.enabled AND n=0) OR n>20 OR EXISTS(
  SELECT 1 FROM (SELECT position,delay_minutes,row_number() OVER(ORDER BY position) AS expected,
    lag(delay_minutes) OVER(ORDER BY position) AS previous FROM crm_workflow_steps WHERE workflow_id=NEW.id) s
  WHERE position<>expected OR delay_minutes<previous)
 OR EXISTS(SELECT 1 FROM crm_workflow_steps s JOIN crm_message_templates t ON t.id=s.template_id
   WHERE s.workflow_id=NEW.id AND (t.owner_member_id<>NEW.owner_member_id
    OR s.kind='SHARING' AND t.kind<>'SHARING' OR s.kind='EDUCATION' AND t.kind NOT IN ('EDUCATION','NURTURING')))
 THEN RAISE EXCEPTION 'Complete ordered workflow and owned templates required'; END IF;
 RETURN NEW;
END $$;
CREATE CONSTRAINT TRIGGER crm_workflow_complete AFTER INSERT ON crm_workflow_versions DEFERRABLE INITIALLY DEFERRED
 FOR EACH ROW EXECUTE FUNCTION validate_crm_workflow();
-- A published version's steps can only be inserted in its original transaction.
CREATE FUNCTION guard_crm_workflow_step() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM crm_workflow_versions WHERE id=NEW.workflow_id AND xmin=pg_current_xact_id()::xid)
 THEN RAISE EXCEPTION 'Workflow steps are versioned together'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER crm_workflow_step_guard BEFORE INSERT ON crm_workflow_steps FOR EACH ROW EXECUTE FUNCTION guard_crm_workflow_step();

CREATE FUNCTION crm_task_unblocked(task bigint) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT 1 FROM crm_followups f LEFT JOIN crm_workflow_runs r ON r.id=f.workflow_run_id
  LEFT JOIN crm_workflow_steps s ON s.id=f.workflow_step_id WHERE f.id=task AND
   (f.workflow_run_id IS NULL OR r.status='ACTIVE' AND NOT EXISTS(
    SELECT 1 FROM crm_followups previous JOIN crm_workflow_steps step ON step.id=previous.workflow_step_id
    WHERE previous.workflow_run_id=f.workflow_run_id AND step.position<s.position AND previous.status<>'DONE')));
$$;
CREATE FUNCTION guard_crm_automation_task() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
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
CREATE TRIGGER crm_automation_task_guard BEFORE INSERT OR UPDATE ON crm_followups FOR EACH ROW EXECUTE FUNCTION guard_crm_automation_task();

CREATE FUNCTION guard_crm_workflow_run() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Workflow history cannot be deleted'; END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.status<>'ACTIVE' OR NOT EXISTS(SELECT 1 FROM crm_leads l JOIN members m ON m.id=l.owner_member_id
    JOIN crm_workflow_versions w ON w.id=NEW.workflow_id AND w.owner_member_id=l.owner_member_id AND w.stage=l.stage
    WHERE l.id=NEW.lead_id AND l.owner_member_id=NEW.owner_member_id AND l.version=NEW.lead_version
     AND m.status='Aktif' AND w.enabled AND EXISTS(SELECT 1 FROM crm_workflow_steps WHERE workflow_id=w.id)
     AND w.version=(SELECT max(version) FROM crm_workflow_versions WHERE owner_member_id=w.owner_member_id AND stage=w.stage))
  THEN RAISE EXCEPTION 'Active workflow must match current prospect'; END IF;
  SELECT updated_at INTO NEW.started_at FROM crm_leads WHERE id=NEW.lead_id; NEW.ended_at:=NULL;
 ELSE
  IF OLD.status<>'ACTIVE' OR NEW.status NOT IN ('COMPLETED','CANCELLED') OR
   ROW(NEW.id,NEW.lead_id,NEW.owner_member_id,NEW.lead_version,NEW.workflow_id,NEW.started_at)
    IS DISTINCT FROM ROW(OLD.id,OLD.lead_id,OLD.owner_member_id,OLD.lead_version,OLD.workflow_id,OLD.started_at)
  THEN RAISE EXCEPTION 'Invalid workflow transition'; END IF;
  IF NEW.status='COMPLETED' AND (EXISTS(SELECT 1 FROM crm_followups WHERE workflow_run_id=OLD.id AND status<>'DONE')
   OR (SELECT count(*) FROM crm_followups WHERE workflow_run_id=OLD.id)<>(SELECT count(*) FROM crm_workflow_steps WHERE workflow_id=OLD.workflow_id))
  THEN RAISE EXCEPTION 'All workflow steps must be complete'; END IF;
  NEW.ended_at:=clock_timestamp();
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER crm_workflow_run_guard BEFORE INSERT OR UPDATE OR DELETE ON crm_workflow_runs FOR EACH ROW EXECUTE FUNCTION guard_crm_workflow_run();
CREATE FUNCTION audit_crm_workflow_run() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 INSERT INTO crm_workflow_events(run_id,event) VALUES(NEW.id,CASE WHEN TG_OP='INSERT' THEN 'STARTED' ELSE NEW.status END);
 IF NEW.status='CANCELLED' THEN UPDATE crm_followups SET status='CANCELLED' WHERE workflow_run_id=NEW.id AND status='PENDING'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER crm_workflow_run_audit AFTER INSERT OR UPDATE ON crm_workflow_runs FOR EACH ROW EXECUTE FUNCTION audit_crm_workflow_run();
CREATE FUNCTION advance_crm_workflow() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF NEW.workflow_run_id IS NOT NULL THEN
  PERFORM id FROM crm_workflow_runs WHERE id=NEW.workflow_run_id FOR UPDATE;
  IF NEW.status='CANCELLED' THEN UPDATE crm_workflow_runs SET status='CANCELLED' WHERE id=NEW.workflow_run_id AND status='ACTIVE';
  ELSIF NEW.status='DONE' AND NOT EXISTS(SELECT 1 FROM crm_followups WHERE workflow_run_id=NEW.workflow_run_id AND status<>'DONE') THEN
   UPDATE crm_workflow_runs SET status='COMPLETED' WHERE id=NEW.workflow_run_id AND status='ACTIVE';
  END IF;
 END IF; RETURN NEW;
END $$;
CREATE TRIGGER crm_workflow_advance AFTER UPDATE ON crm_followups FOR EACH ROW EXECUTE FUNCTION advance_crm_workflow();

CREATE FUNCTION enroll_crm_workflow(lead bigint, owner bigint) RETURNS bigint LANGUAGE plpgsql AS $$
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
CREATE FUNCTION crm_stage_automation() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF TG_OP='UPDATE' AND OLD.stage=NEW.stage THEN RETURN NEW; END IF;
 UPDATE crm_workflow_runs SET status='CANCELLED' WHERE lead_id=NEW.id AND status='ACTIVE';
 IF NEW.stage<>'REGISTERED' THEN PERFORM enroll_crm_workflow(NEW.id,NEW.owner_member_id); END IF;
 RETURN NEW;
END $$;
-- On updates, stop automation before the existing lead audit cancels registration tasks.
CREATE TRIGGER crm_automation_stage AFTER UPDATE OF stage ON crm_leads FOR EACH ROW EXECUTE FUNCTION crm_stage_automation();
CREATE TRIGGER crm_workflow_new_lead AFTER INSERT ON crm_leads FOR EACH ROW EXECUTE FUNCTION crm_stage_automation();
CREATE TRIGGER crm_workflow_version_immutable BEFORE UPDATE OR DELETE ON crm_workflow_versions FOR EACH ROW EXECUTE FUNCTION verification_immutable();
CREATE TRIGGER crm_workflow_step_immutable BEFORE UPDATE OR DELETE ON crm_workflow_steps FOR EACH ROW EXECUTE FUNCTION verification_immutable();
CREATE TRIGGER crm_workflow_event_time BEFORE INSERT ON crm_workflow_events FOR EACH ROW EXECUTE FUNCTION verification_server_time();
CREATE TRIGGER crm_workflow_event_immutable BEFORE UPDATE OR DELETE ON crm_workflow_events FOR EACH ROW EXECUTE FUNCTION verification_immutable();
COMMIT;
