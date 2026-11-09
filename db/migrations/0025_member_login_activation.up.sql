BEGIN;
-- Existing accounts keep their hashes and policy. Pending members have no password.
ALTER TABLE login_credentials ALTER COLUMN password_hash DROP NOT NULL;
ALTER TABLE login_credentials ADD CONSTRAINT pending_login_password_check CHECK
 (password_hash IS NOT NULL OR (NOT enabled AND role='Member' AND NOT mfa_enabled));
CREATE TABLE login_activations (
 id uuid PRIMARY KEY,
 member_id bigint NOT NULL UNIQUE REFERENCES login_credentials(member_id) ON DELETE RESTRICT,
 registration_id bigint NOT NULL UNIQUE REFERENCES registrations(id) ON DELETE RESTRICT,
 process_id uuid NOT NULL UNIQUE REFERENCES verification_processes(id) ON DELETE RESTRICT,
 credential_version bigint NOT NULL CHECK(credential_version>0),
 token_hash bytea NOT NULL CHECK(octet_length(token_hash)=32),
 token_ciphertext bytea,
 expires_at timestamptz NOT NULL,
 consumed_at timestamptz,
 state text NOT NULL DEFAULT 'PENDING' CHECK(state IN ('PENDING','SENDING','SENT','COMPLETE')),
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts>=0),
 next_attempt_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 last_requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 lease_token uuid, lease_expires_at timestamptz, sent_at timestamptz,
 last_error_code text CHECK(last_error_code IS NULL OR last_error_code='DELIVERY_UNAVAILABLE'),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(expires_at>created_at),
 CHECK((consumed_at IS NOT NULL)=(state='COMPLETE')),
 CHECK((token_ciphertext IS NULL)=(consumed_at IS NOT NULL)),
 CHECK((state='SENDING')=(lease_token IS NOT NULL AND lease_expires_at IS NOT NULL)),
 CHECK((lease_token IS NULL)=(lease_expires_at IS NULL))
);
CREATE INDEX login_activation_delivery_idx ON login_activations(next_attempt_at,id) WHERE state IN ('PENDING','SENDING');
CREATE TABLE login_activation_audit (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 activation_id uuid NOT NULL REFERENCES login_activations(id) ON DELETE RESTRICT,
 event text NOT NULL CHECK(event IN ('PREPARED','REQUESTED','REISSUED','SENT','RETRY','ACTIVATED')),
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX login_activation_audit_idx ON login_activation_audit(activation_id,id);
CREATE TRIGGER login_activation_audit_time BEFORE INSERT ON login_activation_audit FOR EACH ROW EXECUTE FUNCTION verification_server_time();
CREATE TRIGGER login_activation_audit_immutable BEFORE UPDATE OR DELETE ON login_activation_audit FOR EACH ROW EXECUTE FUNCTION verification_immutable();
CREATE FUNCTION guard_login_activation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Activation history cannot be deleted'; END IF;
 IF TG_OP='INSERT' THEN
  IF NOT EXISTS(SELECT 1 FROM registrations r JOIN registration_verifications rv ON rv.registration_id=r.id
    JOIN verification_processes p ON p.id=rv.process_id JOIN login_credentials c ON c.member_id=r.member_id
    WHERE r.id=NEW.registration_id AND r.member_id=NEW.member_id AND rv.process_id=NEW.process_id
    AND p.purpose='registration' AND c.password_hash IS NULL AND NOT c.enabled AND c.role='Member'
    AND c.credential_version=NEW.credential_version)
   THEN RAISE EXCEPTION 'Verified registration and pending member credential required'; END IF;
  NEW.created_at:=clock_timestamp();
 ELSE
  IF OLD.consumed_at IS NOT NULL OR ROW(NEW.id,NEW.member_id,NEW.registration_id,NEW.process_id,NEW.credential_version,NEW.created_at)
    IS DISTINCT FROM ROW(OLD.id,OLD.member_id,OLD.registration_id,OLD.process_id,OLD.credential_version,OLD.created_at)
   THEN RAISE EXCEPTION 'Immutable activation identity or consumed token'; END IF;
  IF NEW.token_hash<>OLD.token_hash AND (OLD.expires_at>clock_timestamp() OR NEW.expires_at<=clock_timestamp())
   THEN RAISE EXCEPTION 'Only expired activation tokens can rotate'; END IF;
  IF NEW.consumed_at IS NOT NULL THEN
   IF NOT EXISTS(SELECT 1 FROM login_credentials c WHERE c.member_id=OLD.member_id AND c.enabled
    AND c.password_hash IS NOT NULL AND c.role='Member' AND c.credential_version=OLD.credential_version+1)
    THEN RAISE EXCEPTION 'New member password must be committed atomically'; END IF;
   NEW.consumed_at:=clock_timestamp();
  END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER login_activation_guard BEFORE INSERT OR UPDATE OR DELETE ON login_activations FOR EACH ROW EXECUTE FUNCTION guard_login_activation();
COMMIT;
