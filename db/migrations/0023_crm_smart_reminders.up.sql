BEGIN;
CREATE TABLE crm_reminder_settings (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 version integer NOT NULL UNIQUE CHECK(version>0), enabled boolean NOT NULL,
 time_zone text NOT NULL CHECK(octet_length(time_zone) BETWEEN 1 AND 100),
 send_minute integer NOT NULL CHECK(send_minute BETWEEN 0 AND 1439),
 quiet_start integer NOT NULL CHECK(quiet_start BETWEEN 0 AND 1439),
 quiet_end integer NOT NULL CHECK(quiet_end BETWEEN 0 AND 1439 AND quiet_start<>quiet_end),
 subject text NOT NULL CHECK(octet_length(btrim(subject)) BETWEEN 1 AND 200 AND subject!~E'[\r\n]'),
 body text NOT NULL CHECK(octet_length(btrim(body)) BETWEEN 1 AND 4000),
 actor_member_id bigint NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
 reason text NOT NULL CHECK(octet_length(btrim(reason)) BETWEEN 1 AND 1000),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE crm_reminder_preferences (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 member_id bigint NOT NULL REFERENCES login_credentials(member_id) ON DELETE RESTRICT,
 version integer NOT NULL CHECK(version>0), enabled boolean NOT NULL,
 credential_version bigint NOT NULL CHECK(credential_version>0),
 email_hash bytea NOT NULL CHECK(octet_length(email_hash)=32),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), UNIQUE(member_id,version)
);
CREATE TABLE crm_reminder_deliveries (
 id uuid PRIMARY KEY, member_id bigint NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
 preference_id bigint NOT NULL REFERENCES crm_reminder_preferences(id) ON DELETE RESTRICT,
 activity_day date NOT NULL, settings_id bigint NOT NULL REFERENCES crm_reminder_settings(id) ON DELETE RESTRICT,
 state text NOT NULL DEFAULT 'PENDING' CHECK(state IN ('PENDING','SENDING','SENT','SKIPPED','UNKNOWN')),
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 3),
 lease_token uuid, lease_expires_at timestamptz,
 next_attempt_at timestamptz NOT NULL DEFAULT clock_timestamp(), last_attempt_at timestamptz, sent_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(member_id,activity_day), CHECK(state='SENDING' AND lease_token IS NOT NULL AND lease_expires_at IS NOT NULL
   OR state<>'SENDING' AND lease_token IS NULL AND lease_expires_at IS NULL),
 CHECK((state='SENT')=(sent_at IS NOT NULL))
);
CREATE INDEX crm_reminder_retry_idx ON crm_reminder_deliveries(next_attempt_at,id) WHERE state='PENDING';
CREATE INDEX crm_reminder_lease_idx ON crm_reminder_deliveries(lease_expires_at,id) WHERE state='SENDING';
CREATE INDEX crm_reminder_recent_idx ON crm_reminder_deliveries(member_id,last_attempt_at DESC) WHERE state IN ('SENT','SENDING','UNKNOWN');
CREATE TABLE crm_reminder_audit (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 delivery_id uuid NOT NULL REFERENCES crm_reminder_deliveries(id) ON DELETE RESTRICT,
 attempt integer NOT NULL CHECK(attempt BETWEEN 1 AND 3),
 event text NOT NULL CHECK(event IN ('STARTED','ACCEPTED','NOT_ACCEPTED','UNKNOWN','SKIPPED')),
 code text NOT NULL CHECK(code IN ('ATTEMPT','SMTP_ACCEPTED','SMTP_NOT_ACCEPTED','DELIVERY_UNCERTAIN','INELIGIBLE','EXPIRED_ATTEMPT')),
 detail_count integer NOT NULL DEFAULT 0 CHECK(detail_count BETWEEN 0 AND 10),
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(), UNIQUE(delivery_id,attempt,event)
);
CREATE INDEX crm_reminder_audit_delivery_idx ON crm_reminder_audit(delivery_id,id DESC);
CREATE FUNCTION guard_crm_reminder_settings() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM verification_superadmins s JOIN members m ON m.id=s.member_id WHERE s.member_id=NEW.actor_member_id AND s.enabled AND m.status='Aktif')
 OR NEW.version<>(SELECT coalesce(max(version),0)+1 FROM crm_reminder_settings)
 OR NOT EXISTS(SELECT 1 FROM pg_timezone_names WHERE name=NEW.time_zone)
 THEN RAISE EXCEPTION 'Authorized consecutive reminder settings required'; END IF;
 NEW.created_at:=clock_timestamp(); RETURN NEW;
END $$;
CREATE TRIGGER crm_reminder_settings_guard BEFORE INSERT ON crm_reminder_settings FOR EACH ROW EXECUTE FUNCTION guard_crm_reminder_settings();
CREATE FUNCTION guard_crm_reminder_preference() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF NEW.version<>(SELECT coalesce(max(version),0)+1 FROM crm_reminder_preferences WHERE member_id=NEW.member_id)
 OR NOT EXISTS(SELECT 1 FROM login_credentials c JOIN members m ON m.id=c.member_id WHERE c.member_id=NEW.member_id AND c.enabled
  AND m.status='Aktif' AND c.credential_version=NEW.credential_version AND btrim(c.contact_verification_ref)<>'')
 THEN RAISE EXCEPTION 'Verified active account and consecutive preference required'; END IF;
 NEW.created_at:=clock_timestamp(); RETURN NEW;
END $$;
CREATE TRIGGER crm_reminder_preference_guard BEFORE INSERT ON crm_reminder_preferences FOR EACH ROW EXECUTE FUNCTION guard_crm_reminder_preference();
CREATE FUNCTION guard_crm_reminder_delivery() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Reminder history is permanent'; END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.state<>'PENDING' OR NEW.attempts<>0 OR NEW.last_attempt_at IS NOT NULL OR NEW.sent_at IS NOT NULL THEN RAISE EXCEPTION 'Reminder must start pending'; END IF;
  IF NOT EXISTS(SELECT 1 FROM crm_reminder_preferences WHERE id=NEW.preference_id AND member_id=NEW.member_id AND enabled)
  THEN RAISE EXCEPTION 'Recipient permission must belong to this member'; END IF;
  NEW.created_at:=clock_timestamp();
 ELSE
  IF ROW(NEW.id,NEW.member_id,NEW.preference_id,NEW.activity_day,NEW.settings_id,NEW.created_at) IS DISTINCT FROM ROW(OLD.id,OLD.member_id,OLD.preference_id,OLD.activity_day,OLD.settings_id,OLD.created_at)
   OR NOT (OLD.state='PENDING' AND NEW.state='SENDING' AND NEW.attempts=OLD.attempts+1
    OR OLD.state='SENDING' AND NEW.state IN ('PENDING','SENT','SKIPPED','UNKNOWN') AND NEW.attempts=OLD.attempts)
  THEN RAISE EXCEPTION 'Invalid reminder transition'; END IF;
  NEW.last_attempt_at:=OLD.last_attempt_at;
  IF NEW.state='SENDING' THEN NEW.last_attempt_at:=clock_timestamp(); END IF;
  IF NEW.state='SENT' THEN NEW.sent_at:=clock_timestamp(); END IF;
 END IF; RETURN NEW;
END $$;
CREATE TRIGGER crm_reminder_delivery_guard BEFORE INSERT OR UPDATE OR DELETE ON crm_reminder_deliveries FOR EACH ROW EXECUTE FUNCTION guard_crm_reminder_delivery();
CREATE TRIGGER crm_reminder_settings_immutable BEFORE UPDATE OR DELETE ON crm_reminder_settings FOR EACH ROW EXECUTE FUNCTION verification_immutable();
CREATE TRIGGER crm_reminder_preferences_immutable BEFORE UPDATE OR DELETE ON crm_reminder_preferences FOR EACH ROW EXECUTE FUNCTION verification_immutable();
CREATE TRIGGER crm_reminder_audit_immutable BEFORE UPDATE OR DELETE ON crm_reminder_audit FOR EACH ROW EXECUTE FUNCTION verification_immutable();
CREATE TRIGGER crm_reminder_audit_time BEFORE INSERT ON crm_reminder_audit FOR EACH ROW EXECUTE FUNCTION verification_server_time();
COMMIT;
