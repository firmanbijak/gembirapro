BEGIN;
-- Passwordless access is a separate, short-lived OTP. Existing passwords stay intact.
ALTER TABLE candidate_verification_proofs DROP CONSTRAINT candidate_verification_proofs_method_check;
ALTER TABLE candidate_verification_proofs ADD CONSTRAINT candidate_verification_proofs_method_check CHECK(method IN ('EMAIL_OTP','WHATSAPP_OTP','MANUAL','ADMIN_ACCESS_CODE'));
ALTER TABLE auth_sessions ADD COLUMN primary_method text NOT NULL DEFAULT 'PASSWORD' CHECK(primary_method IN ('PASSWORD','EMAIL_CODE','ADMIN_CODE'));
ALTER TABLE login_credentials DROP CONSTRAINT pending_login_password_check;
ALTER TABLE login_credentials ADD CONSTRAINT pending_login_password_check CHECK
 (password_hash IS NOT NULL OR role IN ('Member','Stokis','Master Stokis'));
ALTER TABLE verification_processes DROP CONSTRAINT verification_processes_purpose_check;
ALTER TABLE verification_processes ADD CONSTRAINT verification_processes_purpose_check
 CHECK(purpose IN ('registration','login_mfa','crm_capture','member_access','account_email'));

CREATE TABLE account_access_requests (
 id uuid PRIMARY KEY,
 member_id bigint NOT NULL REFERENCES login_credentials(member_id) ON DELETE RESTRICT,
 purpose text NOT NULL CHECK(purpose IN ('LOGIN','EMAIL_CHANGE')),
 source text NOT NULL CHECK(source IN ('EMAIL','SUPERADMIN')),
 kind text NOT NULL CHECK(kind IN ('WELCOME','LOGIN','EMAIL_CHANGE')),
 generation bigint NOT NULL DEFAULT 1 CHECK(generation>0),
 credential_version bigint NOT NULL CHECK(credential_version>0),
 contact_hash bytea NOT NULL CHECK(octet_length(contact_hash)=32),
 new_email text CHECK(octet_length(new_email) BETWEEN 3 AND 254),
 process_id uuid UNIQUE REFERENCES verification_processes(id) ON DELETE RESTRICT,
 process_cipher bytea,
 challenge_id uuid UNIQUE REFERENCES otp_challenges(id) ON DELETE RESTRICT,
 state text NOT NULL DEFAULT 'PENDING' CHECK(state IN ('PENDING','SENDING','SENT','CONSUMED','CANCELLED','UNKNOWN')),
 lease_token uuid, lease_expires_at timestamptz,
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts>=0),
 next_attempt_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(member_id,purpose),
 CHECK((purpose='EMAIL_CHANGE')=(new_email IS NOT NULL)),
 CHECK((process_id IS NULL)=(process_cipher IS NULL)),
 CHECK((state='SENDING')=(lease_token IS NOT NULL AND lease_expires_at IS NOT NULL)),
 CHECK((lease_token IS NULL)=(lease_expires_at IS NULL)),
 CHECK(state<>'SENT' OR challenge_id IS NOT NULL),
 CHECK(source<>'SUPERADMIN' OR purpose='LOGIN')
);
CREATE INDEX account_access_pending_idx ON account_access_requests(next_attempt_at,id) WHERE state IN ('PENDING','SENDING');
CREATE TABLE member_account_onboarding (
 registration_id bigint PRIMARY KEY REFERENCES registrations(id) ON DELETE RESTRICT,
 member_id bigint NOT NULL UNIQUE REFERENCES login_credentials(member_id) ON DELETE RESTRICT,
 request_id uuid NOT NULL REFERENCES account_access_requests(id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE account_access_consumptions (
 proof_id uuid PRIMARY KEY REFERENCES candidate_verification_proofs(id) ON DELETE RESTRICT,
 process_id uuid NOT NULL UNIQUE REFERENCES verification_processes(id) ON DELETE RESTRICT,
 request_id uuid NOT NULL REFERENCES account_access_requests(id) ON DELETE RESTRICT,
 session_id uuid UNIQUE REFERENCES auth_sessions(id) ON DELETE RESTRICT,
 consumed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(proof_id,process_id) REFERENCES candidate_verification_proofs(id,process_id) ON DELETE RESTRICT
);
CREATE TABLE account_access_audit (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 member_id bigint NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
 actor_member_id bigint REFERENCES members(id) ON DELETE RESTRICT,
 request_id uuid REFERENCES account_access_requests(id) ON DELETE RESTRICT,
 event text NOT NULL CHECK(event IN ('ACCOUNT_READY','REQUESTED','SENT','RETRY','DELIVERY_UNKNOWN','LOGIN_CODE_USED','ACCESS_RESET','EMAIL_CHANGE_REQUESTED','EMAIL_CHANGED','STALE_SEND')),
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX account_access_member_audit_idx ON account_access_audit(member_id,id);
CREATE TRIGGER account_access_audit_time BEFORE INSERT ON account_access_audit FOR EACH ROW EXECUTE FUNCTION verification_server_time();
CREATE TRIGGER account_access_audit_immutable BEFORE UPDATE OR DELETE ON account_access_audit FOR EACH ROW EXECUTE FUNCTION verification_immutable();
CREATE TRIGGER account_access_consumptions_immutable BEFORE UPDATE OR DELETE ON account_access_consumptions FOR EACH ROW EXECUTE FUNCTION verification_immutable();
CREATE TRIGGER member_account_onboarding_immutable BEFORE UPDATE OR DELETE ON member_account_onboarding FOR EACH ROW EXECUTE FUNCTION verification_immutable();
CREATE FUNCTION guard_account_access_consumption() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM account_access_requests r JOIN candidate_verification_proofs proof ON proof.id=NEW.proof_id
   JOIN verification_processes p ON p.id=proof.process_id JOIN otp_challenges c ON c.id=proof.challenge_id
   WHERE r.id=NEW.request_id AND r.process_id=NEW.process_id AND p.id=NEW.process_id
   AND proof.method=CASE r.source WHEN 'SUPERADMIN' THEN 'ADMIN_ACCESS_CODE' ELSE 'EMAIL_OTP' END AND proof.expires_at>clock_timestamp() AND c.status='verified'
   AND c.id=r.challenge_id AND r.contact_hash=p.email_hash AND r.state='SENT'
   AND ((r.purpose='LOGIN' AND p.purpose='member_access' AND EXISTS(
     SELECT 1 FROM auth_sessions s WHERE s.id=NEW.session_id AND s.member_id=r.member_id))
    OR (r.purpose='EMAIL_CHANGE' AND p.purpose='account_email' AND NEW.session_id IS NULL)))
 THEN RAISE EXCEPTION 'Current account OTP and matching session required'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER account_access_consumption_guard BEFORE INSERT ON account_access_consumptions FOR EACH ROW EXECUTE FUNCTION guard_account_access_consumption();
CREATE OR REPLACE FUNCTION guard_candidate_proof() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE contact bytea; channel_name text; valid_source boolean;
BEGIN
    NEW.verified_at:=clock_timestamp();
    IF NEW.method='ADMIN_ACCESS_CODE' AND NOT EXISTS(
      SELECT 1 FROM verification_processes p JOIN account_access_requests r ON r.process_id=p.id
      WHERE p.id=NEW.process_id AND p.purpose='member_access' AND r.source='SUPERADMIN' AND r.purpose='LOGIN'
      AND r.state='SENT' AND r.challenge_id=NEW.challenge_id)
    THEN RAISE EXCEPTION 'Authorized operator login delivery required'; END IF;
    IF NEW.method='MANUAL' THEN
        SELECT r.contact_hash,r.channel,r.status='Approved' INTO contact,channel_name,valid_source
            FROM manual_verification_requests r WHERE r.id=NEW.manual_request_id AND r.process_id=NEW.process_id;
    ELSE
        SELECT c.contact_hash,c.channel,c.status='verified' AND c.expires_at>clock_timestamp()
            INTO contact,channel_name,valid_source FROM otp_challenges c
            WHERE c.id=NEW.challenge_id AND c.process_id=NEW.process_id
                AND c.channel=CASE NEW.method WHEN 'EMAIL_OTP' THEN 'email' WHEN 'ADMIN_ACCESS_CODE' THEN 'email' ELSE 'whatsapp' END;
    END IF;
    IF valid_source IS DISTINCT FROM true OR NOT EXISTS (
        SELECT 1 FROM verification_processes p WHERE p.id=NEW.process_id
            AND NEW.expires_at<=p.expires_at AND p.expires_at>clock_timestamp()
            AND contact=CASE channel_name WHEN 'email' THEN p.email_hash ELSE p.whatsapp_hash END)
    THEN RAISE EXCEPTION 'Valid contact verification source required'; END IF;
    RETURN NEW;
END;
$$;
COMMIT;
