BEGIN;

-- Foundation only: no login issuer, sessions, MFA results, or admin grants seeded.
CREATE TABLE trusted_device_policy (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    enabled boolean NOT NULL DEFAULT false,
    validity_days smallint NOT NULL DEFAULT 30 CHECK (validity_days IN (7,30,90)),
    version bigint NOT NULL DEFAULT 1 CHECK (version>0),
    changed_by bigint REFERENCES verification_superadmins(member_id) ON DELETE RESTRICT,
    change_reason text,
    changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    CHECK ((changed_by IS NULL AND change_reason IS NULL AND version=1)
        OR (changed_by IS NOT NULL AND octet_length(btrim(change_reason)) BETWEEN 1 AND 1000
            AND change_reason IS NOT NULL))
);
INSERT INTO trusted_device_policy(singleton) VALUES(true);

CREATE TABLE trusted_devices (
    id uuid PRIMARY KEY,
    member_id bigint NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
    token_hash bytea NOT NULL UNIQUE CHECK (octet_length(token_hash)=32),
    enrollment_session_hash bytea NOT NULL CHECK (octet_length(enrollment_session_hash)=32),
    policy_version bigint NOT NULL CHECK (policy_version>0),
    mfa_verified_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    expires_at timestamptz NOT NULL,
    revoked_at timestamptz,
    revoked_by bigint REFERENCES verification_superadmins(member_id) ON DELETE RESTRICT,
    revoke_reason text,
    CHECK (mfa_verified_at<=created_at AND expires_at>created_at
        AND expires_at<=created_at+interval '90 days'),
    CHECK ((revoked_at IS NULL AND revoked_by IS NULL AND revoke_reason IS NULL)
        OR (revoked_at IS NOT NULL AND revoked_by IS NOT NULL AND revoke_reason IS NOT NULL
            AND octet_length(btrim(revoke_reason)) BETWEEN 1 AND 1000))
);
CREATE INDEX trusted_devices_member_idx ON trusted_devices(member_id,created_at DESC);
CREATE INDEX trusted_devices_expiry_idx ON trusted_devices(expires_at) WHERE revoked_at IS NULL;

CREATE TABLE trusted_device_audit (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    event text NOT NULL CHECK (event IN ('POLICY_CHANGED','DEVICE_TRUSTED','DEVICE_REVOKED')),
    actor_member_id bigint NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
    device_id uuid REFERENCES trusted_devices(id) ON DELETE RESTRICT,
    policy_version bigint NOT NULL CHECK (policy_version>0),
    previous_enabled boolean,
    previous_validity_days smallint CHECK (previous_validity_days IN (7,30,90)),
    enabled boolean,
    validity_days smallint CHECK (validity_days IN (7,30,90)),
    reason text NOT NULL CHECK (octet_length(btrim(reason)) BETWEEN 1 AND 1000),
    occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    CHECK ((event='POLICY_CHANGED' AND device_id IS NULL AND previous_enabled IS NOT NULL
        AND previous_validity_days IS NOT NULL AND enabled IS NOT NULL AND validity_days IS NOT NULL)
        OR (event<>'POLICY_CHANGED' AND device_id IS NOT NULL))
);
CREATE INDEX trusted_device_audit_device_idx ON trusted_device_audit(device_id,occurred_at);
CREATE TRIGGER trusted_device_audit_time BEFORE INSERT ON trusted_device_audit
    FOR EACH ROW EXECUTE FUNCTION verification_server_time();
CREATE TRIGGER trusted_device_audit_immutable BEFORE UPDATE OR DELETE ON trusted_device_audit
    FOR EACH ROW EXECUTE FUNCTION verification_immutable();

CREATE FUNCTION guard_trusted_device_policy() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Trusted device policy cannot be deleted'; END IF;
    IF NOT EXISTS(SELECT 1 FROM verification_superadmins s JOIN members m ON m.id=s.member_id
        WHERE s.member_id=NEW.changed_by AND s.enabled AND m.status='Aktif' FOR SHARE OF s,m)
    THEN RAISE EXCEPTION 'Active Superadmin required'; END IF;
    IF NEW.singleton IS DISTINCT FROM OLD.singleton THEN RAISE EXCEPTION 'Invalid policy identity'; END IF;
    NEW.version:=OLD.version+1;
    NEW.changed_at:=clock_timestamp();
    RETURN NEW;
END;
$$;
CREATE TRIGGER guard_trusted_device_policy BEFORE UPDATE OR DELETE ON trusted_device_policy
    FOR EACH ROW EXECUTE FUNCTION guard_trusted_device_policy();

CREATE FUNCTION audit_trusted_device_policy() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO trusted_device_audit(event,actor_member_id,policy_version,previous_enabled,previous_validity_days,
        enabled,validity_days,reason)
    VALUES('POLICY_CHANGED',NEW.changed_by,NEW.version,OLD.enabled,OLD.validity_days,
        NEW.enabled,NEW.validity_days,NEW.change_reason);
    RETURN NEW;
END;
$$;
CREATE TRIGGER audit_trusted_device_policy AFTER UPDATE ON trusted_device_policy
    FOR EACH ROW EXECUTE FUNCTION audit_trusted_device_policy();

CREATE FUNCTION guard_trusted_device() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE policy trusted_device_policy%ROWTYPE;
BEGIN
    IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Trusted device history cannot be deleted'; END IF;
    SELECT * INTO policy FROM trusted_device_policy WHERE singleton FOR SHARE;
    IF TG_OP='INSERT' THEN
        IF policy.enabled IS DISTINCT FROM true OR NEW.policy_version<>policy.version
            OR NEW.expires_at>NEW.created_at+make_interval(days=>policy.validity_days)
            OR NEW.revoked_at IS NOT NULL
        THEN RAISE EXCEPTION 'Trusted device policy does not permit enrollment'; END IF;
    ELSE
        IF OLD.revoked_at IS NOT NULL OR NEW.revoked_at IS NULL
            OR ROW(NEW.id,NEW.member_id,NEW.token_hash,NEW.enrollment_session_hash,NEW.policy_version,
                NEW.mfa_verified_at,NEW.created_at,NEW.expires_at)
                IS DISTINCT FROM ROW(OLD.id,OLD.member_id,OLD.token_hash,OLD.enrollment_session_hash,
                    OLD.policy_version,OLD.mfa_verified_at,OLD.created_at,OLD.expires_at)
        THEN RAISE EXCEPTION 'Trusted device permits only revocation'; END IF;
        IF NOT EXISTS(SELECT 1 FROM verification_superadmins s JOIN members m ON m.id=s.member_id
            WHERE s.member_id=NEW.revoked_by AND s.enabled AND m.status='Aktif' FOR SHARE OF s,m)
        THEN RAISE EXCEPTION 'Active Superadmin required'; END IF;
        NEW.revoked_at:=clock_timestamp();
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER guard_trusted_device BEFORE INSERT OR UPDATE OR DELETE ON trusted_devices
    FOR EACH ROW EXECUTE FUNCTION guard_trusted_device();

CREATE FUNCTION audit_trusted_device() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO trusted_device_audit(event,actor_member_id,device_id,policy_version,reason)
    VALUES(CASE WHEN TG_OP='INSERT' THEN 'DEVICE_TRUSTED' ELSE 'DEVICE_REVOKED' END,
        CASE WHEN TG_OP='INSERT' THEN NEW.member_id ELSE NEW.revoked_by END,NEW.id,NEW.policy_version,
        CASE WHEN TG_OP='INSERT' THEN 'User opted in after verified MFA' ELSE NEW.revoke_reason END);
    RETURN NEW;
END;
$$;
CREATE TRIGGER audit_trusted_device AFTER INSERT OR UPDATE ON trusted_devices
    FOR EACH ROW EXECUTE FUNCTION audit_trusted_device();

COMMIT;
