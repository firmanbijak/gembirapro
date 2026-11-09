BEGIN;

ALTER TABLE verification_processes ADD COLUMN purpose text NOT NULL DEFAULT 'registration'
    CHECK (purpose IN ('registration','login_mfa'));

CREATE TABLE login_credentials (
    member_id bigint PRIMARY KEY REFERENCES members(id) ON DELETE RESTRICT,
    email text NOT NULL UNIQUE CHECK (octet_length(email) BETWEEN 3 AND 254 AND email !~ '[[:space:]]'),
    password_hash text NOT NULL CHECK (password_hash ~ '^scrypt\$131072\$8\$1\$[0-9a-f]{32}\$[0-9a-f]{128}$'),
    contact_verification_ref text NOT NULL CHECK (octet_length(btrim(contact_verification_ref)) BETWEEN 1 AND 1000),
    role text NOT NULL DEFAULT 'Member' CHECK (role IN ('Member','Stokis','Master Stokis','Admin','Finance')),
    enabled boolean NOT NULL DEFAULT false,
    mfa_enabled boolean NOT NULL DEFAULT false,
    credential_version bigint NOT NULL DEFAULT 1 CHECK (credential_version>0),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE auth_sessions (
    id uuid PRIMARY KEY,
    family_id uuid NOT NULL,
    member_id bigint NOT NULL REFERENCES login_credentials(member_id) ON DELETE RESTRICT,
    token_hash bytea NOT NULL UNIQUE CHECK (octet_length(token_hash)=32),
    credential_version bigint NOT NULL,
    state text NOT NULL CHECK (state IN ('PENDING','ACTIVE','REVOKED')),
    mfa_method text NOT NULL DEFAULT 'none' CHECK (mfa_method IN ('none','otp','trusted_device')),
    authenticated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    expires_at timestamptz NOT NULL CHECK (expires_at>authenticated_at),
    mfa_verified_at timestamptz,
    trusted_device_id uuid REFERENCES trusted_devices(id) ON DELETE RESTRICT,
    otp_process_id uuid UNIQUE REFERENCES verification_processes(id) ON DELETE RESTRICT,
    otp_credential_cipher bytea,
    revoked_at timestamptz,
    UNIQUE(id,member_id),
    CHECK ((otp_process_id IS NULL)=(otp_credential_cipher IS NULL)),
    CHECK ((state='REVOKED')=(revoked_at IS NOT NULL)),
    CHECK ((mfa_method='otp' AND mfa_verified_at IS NOT NULL AND trusted_device_id IS NULL)
        OR (mfa_method='trusted_device' AND trusted_device_id IS NOT NULL AND mfa_verified_at IS NULL)
        OR (mfa_method='none' AND trusted_device_id IS NULL AND mfa_verified_at IS NULL))
);
CREATE INDEX auth_sessions_member_idx ON auth_sessions(member_id) WHERE state<>'REVOKED';
CREATE INDEX auth_sessions_family_idx ON auth_sessions(family_id);
CREATE INDEX auth_sessions_expiry_idx ON auth_sessions(expires_at) WHERE state<>'REVOKED';

CREATE TABLE login_mfa_consumptions (
    proof_id uuid PRIMARY KEY REFERENCES candidate_verification_proofs(id) ON DELETE RESTRICT,
    process_id uuid NOT NULL UNIQUE REFERENCES verification_processes(id) ON DELETE RESTRICT,
    session_id uuid NOT NULL UNIQUE REFERENCES auth_sessions(id) ON DELETE RESTRICT,
    consumed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    FOREIGN KEY(proof_id,process_id) REFERENCES candidate_verification_proofs(id,process_id) ON DELETE RESTRICT
);

CREATE TABLE auth_rate_limits (
    key_hash bytea PRIMARY KEY CHECK (octet_length(key_hash)=32),
    window_start timestamptz NOT NULL DEFAULT clock_timestamp(),
    hits integer NOT NULL CHECK (hits>0)
);

CREATE TABLE auth_audit (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    event text NOT NULL CHECK (event IN ('CREDENTIAL_CREATED','CREDENTIAL_CHANGED','LOGIN_REJECTED','LOGIN_LIMITED',
        'LOGIN_PENDING','LOGIN_ACTIVE','MFA_ACTIVE','LOGOUT','MFA_POLICY_CHANGED')),
    member_id bigint REFERENCES members(id) ON DELETE RESTRICT,
    actor_member_id bigint REFERENCES members(id) ON DELETE RESTRICT,
    session_id uuid REFERENCES auth_sessions(id) ON DELETE RESTRICT,
    reason text,
    database_actor text NOT NULL DEFAULT current_user,
    occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX auth_audit_member_idx ON auth_audit(member_id,occurred_at);
CREATE TRIGGER auth_audit_time BEFORE INSERT ON auth_audit
    FOR EACH ROW EXECUTE FUNCTION verification_server_time();
CREATE TRIGGER auth_audit_immutable BEFORE UPDATE OR DELETE ON auth_audit
    FOR EACH ROW EXECUTE FUNCTION verification_immutable();

CREATE FUNCTION guard_login_credentials() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Login credentials must be disabled, not deleted'; END IF;
    IF TG_OP='UPDATE' THEN
        IF NEW.member_id<>OLD.member_id OR NEW.created_at<>OLD.created_at THEN RAISE EXCEPTION 'Immutable credential identity'; END IF;
        NEW.credential_version:=OLD.credential_version+1;
    ELSE NEW.credential_version:=1; NEW.created_at:=clock_timestamp();
    END IF;
    NEW.updated_at:=clock_timestamp();
    RETURN NEW;
END;
$$;
CREATE TRIGGER guard_login_credentials BEFORE INSERT OR UPDATE OR DELETE ON login_credentials
    FOR EACH ROW EXECUTE FUNCTION guard_login_credentials();
CREATE FUNCTION audit_login_credentials() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO auth_audit(event,member_id) VALUES(
        CASE WHEN TG_OP='INSERT' THEN 'CREDENTIAL_CREATED' ELSE 'CREDENTIAL_CHANGED' END,NEW.member_id);
    RETURN NEW;
END;
$$;
CREATE TRIGGER audit_login_credentials AFTER INSERT OR UPDATE ON login_credentials
    FOR EACH ROW EXECUTE FUNCTION audit_login_credentials();

CREATE FUNCTION require_registration_verification_purpose() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE process uuid;
BEGIN
    process:=NEW.process_id;
    IF NOT EXISTS(SELECT 1 FROM verification_processes WHERE id=process AND purpose='registration')
    THEN RAISE EXCEPTION 'Registration verification purpose required'; END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER manual_registration_purpose BEFORE INSERT ON manual_verification_requests
    FOR EACH ROW EXECUTE FUNCTION require_registration_verification_purpose();
CREATE TRIGGER consumed_registration_purpose BEFORE INSERT ON registration_verifications
    FOR EACH ROW EXECUTE FUNCTION require_registration_verification_purpose();

CREATE FUNCTION guard_login_mfa_consumption() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM candidate_verification_proofs p JOIN verification_processes v ON v.id=p.process_id
        JOIN auth_sessions s ON s.id=NEW.session_id
        WHERE p.id=NEW.proof_id AND p.process_id=NEW.process_id AND v.purpose='login_mfa'
            AND p.method IN ('EMAIL_OTP','WHATSAPP_OTP') AND p.expires_at>clock_timestamp()
            AND v.expires_at>clock_timestamp() AND s.otp_process_id=v.id AND s.mfa_method='otp')
    THEN RAISE EXCEPTION 'Session-bound login MFA proof required'; END IF;
    NEW.consumed_at:=clock_timestamp(); RETURN NEW;
END;
$$;
CREATE TRIGGER guard_login_mfa_consumption BEFORE INSERT ON login_mfa_consumptions
    FOR EACH ROW EXECUTE FUNCTION guard_login_mfa_consumption();
CREATE TRIGGER login_mfa_consumptions_immutable BEFORE UPDATE OR DELETE ON login_mfa_consumptions
    FOR EACH ROW EXECUTE FUNCTION verification_immutable();
COMMIT;
