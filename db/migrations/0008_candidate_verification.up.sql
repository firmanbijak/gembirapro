BEGIN;

-- Internal server records only. No public database roles or seeded approvals.
CREATE TABLE verification_superadmins (
    member_id bigint PRIMARY KEY REFERENCES members(id) ON DELETE RESTRICT,
    enabled boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE verification_processes (
    id uuid PRIMARY KEY,
    subject_hash bytea NOT NULL CHECK (octet_length(subject_hash)=32),
    credential_hash bytea NOT NULL UNIQUE CHECK (octet_length(credential_hash)=32),
    email_hash bytea NOT NULL CHECK (octet_length(email_hash)=32),
    whatsapp_hash bytea CHECK (octet_length(whatsapp_hash)=32),
    expires_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    CHECK (expires_at>created_at)
);

CREATE TABLE verification_rate_limits (
    key_hash bytea PRIMARY KEY CHECK (octet_length(key_hash)=32),
    window_start timestamptz NOT NULL DEFAULT clock_timestamp(),
    hits integer NOT NULL CHECK (hits>=0),
    last_hit_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE otp_challenges (
    id uuid PRIMARY KEY,
    process_id uuid NOT NULL REFERENCES verification_processes(id) ON DELETE RESTRICT,
    channel text NOT NULL CHECK (channel IN ('email','whatsapp')),
    contact_hash bytea NOT NULL CHECK (octet_length(contact_hash)=32),
    verifier bytea NOT NULL CHECK (octet_length(verifier)=32),
    status text NOT NULL CHECK (status IN ('pending','sent','verified','failed','superseded','locked','expired')),
    attempts integer NOT NULL DEFAULT 0 CHECK (attempts>=0),
    max_attempts integer NOT NULL CHECK (max_attempts>0),
    expires_at timestamptz NOT NULL,
    sent_at timestamptz,
    verified_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    CHECK (attempts<=max_attempts),
    CHECK (expires_at>created_at),
    CHECK ((status='verified')=(verified_at IS NOT NULL)),
    CHECK (status NOT IN ('sent','verified') OR sent_at IS NOT NULL)
);
CREATE UNIQUE INDEX otp_challenges_one_active_idx ON otp_challenges(process_id,channel)
    WHERE status IN ('pending','sent');
CREATE INDEX otp_challenges_process_idx ON otp_challenges(process_id,created_at DESC);

CREATE TABLE manual_verification_requests (
    id uuid PRIMARY KEY,
    process_id uuid NOT NULL REFERENCES verification_processes(id) ON DELETE RESTRICT,
    channel text NOT NULL CHECK (channel IN ('email','whatsapp')),
    contact_hash bytea NOT NULL CHECK (octet_length(contact_hash)=32),
    reason text NOT NULL CHECK (octet_length(btrim(reason)) BETWEEN 1 AND 1000),
    evidence_ref text NOT NULL CHECK (octet_length(btrim(evidence_ref)) BETWEEN 1 AND 1000),
    status text NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending','Approved','Rejected')),
    decision_reason text,
    reviewed_evidence_ref text,
    decided_by bigint REFERENCES verification_superadmins(member_id) ON DELETE RESTRICT,
    decided_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    CHECK ((status='Pending' AND decided_by IS NULL AND decided_at IS NULL
                AND decision_reason IS NULL AND reviewed_evidence_ref IS NULL)
        OR (status<>'Pending' AND decided_by IS NOT NULL AND decided_at IS NOT NULL
                AND octet_length(btrim(decision_reason)) BETWEEN 1 AND 1000
                AND octet_length(btrim(reviewed_evidence_ref)) BETWEEN 1 AND 1000
                AND decision_reason IS NOT NULL AND reviewed_evidence_ref IS NOT NULL))
);
CREATE UNIQUE INDEX manual_verification_one_pending_idx ON manual_verification_requests(process_id)
    WHERE status='Pending';
CREATE INDEX manual_verification_queue_idx ON manual_verification_requests(status,created_at);

CREATE TABLE candidate_verification_proofs (
    id uuid PRIMARY KEY,
    process_id uuid NOT NULL REFERENCES verification_processes(id) ON DELETE RESTRICT,
    method text NOT NULL CHECK (method IN ('EMAIL_OTP','WHATSAPP_OTP','MANUAL')),
    challenge_id uuid UNIQUE REFERENCES otp_challenges(id) ON DELETE RESTRICT,
    manual_request_id uuid UNIQUE REFERENCES manual_verification_requests(id) ON DELETE RESTRICT,
    expires_at timestamptz NOT NULL,
    verified_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE(id,process_id),
    CHECK (expires_at>verified_at),
    CHECK ((method='MANUAL' AND manual_request_id IS NOT NULL AND challenge_id IS NULL)
        OR (method<>'MANUAL' AND challenge_id IS NOT NULL AND manual_request_id IS NULL))
);
CREATE INDEX candidate_verification_proofs_process_idx ON candidate_verification_proofs(process_id,expires_at);

CREATE TABLE registration_verifications (
    process_id uuid PRIMARY KEY REFERENCES verification_processes(id) ON DELETE RESTRICT,
    registration_id bigint NOT NULL UNIQUE REFERENCES registrations(id) ON DELETE RESTRICT,
    proof_id uuid NOT NULL UNIQUE,
    consumed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    FOREIGN KEY(proof_id,process_id) REFERENCES candidate_verification_proofs(id,process_id) ON DELETE RESTRICT
);

CREATE TABLE verification_audit (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    process_id uuid NOT NULL REFERENCES verification_processes(id) ON DELETE RESTRICT,
    event text NOT NULL CHECK (event IN ('PROCESS_CREATED','OTP_PENDING','OTP_SENT','OTP_FAILED',
        'OTP_REJECTED','OTP_VERIFIED','MANUAL_REQUESTED','MANUAL_APPROVED','MANUAL_REJECTED','CONSUMED')),
    challenge_id uuid REFERENCES otp_challenges(id) ON DELETE RESTRICT,
    manual_request_id uuid REFERENCES manual_verification_requests(id) ON DELETE RESTRICT,
    actor_member_id bigint REFERENCES members(id) ON DELETE RESTRICT,
    occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX verification_audit_process_idx ON verification_audit(process_id,occurred_at);

CREATE FUNCTION verification_server_time() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.occurred_at:=clock_timestamp(); RETURN NEW; END;
$$;
CREATE TRIGGER verification_audit_server_time BEFORE INSERT ON verification_audit
    FOR EACH ROW EXECUTE FUNCTION verification_server_time();

CREATE FUNCTION verification_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Verification evidence cannot be modified'; END;
$$;
-- Changing contact/subject requires a new process and a new verification.
CREATE TRIGGER verification_processes_immutable BEFORE UPDATE OR DELETE ON verification_processes
    FOR EACH ROW EXECUTE FUNCTION verification_immutable();
CREATE TRIGGER verification_audit_immutable BEFORE UPDATE OR DELETE ON verification_audit
    FOR EACH ROW EXECUTE FUNCTION verification_immutable();
CREATE TRIGGER candidate_proofs_immutable BEFORE UPDATE OR DELETE ON candidate_verification_proofs
    FOR EACH ROW EXECUTE FUNCTION verification_immutable();
CREATE TRIGGER registration_verifications_immutable BEFORE UPDATE OR DELETE ON registration_verifications
    FOR EACH ROW EXECUTE FUNCTION verification_immutable();

CREATE FUNCTION guard_manual_verification() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Manual evidence cannot be deleted'; END IF;
    IF TG_OP='INSERT' THEN
        IF NEW.status<>'Pending' THEN RAISE EXCEPTION 'Manual request must start Pending'; END IF;
        NEW.created_at:=clock_timestamp();
    ELSE
        IF OLD.status<>'Pending' OR NEW.status NOT IN ('Approved','Rejected')
            OR ROW(NEW.id,NEW.process_id,NEW.channel,NEW.contact_hash,NEW.reason,NEW.evidence_ref,NEW.created_at)
                IS DISTINCT FROM ROW(OLD.id,OLD.process_id,OLD.channel,OLD.contact_hash,OLD.reason,OLD.evidence_ref,OLD.created_at)
        THEN RAISE EXCEPTION 'Invalid manual decision transition'; END IF;
        IF NOT EXISTS (SELECT 1 FROM verification_superadmins s JOIN members m ON m.id=s.member_id
            WHERE s.member_id=NEW.decided_by AND s.enabled AND m.status='Aktif' FOR SHARE OF s,m)
        THEN RAISE EXCEPTION 'Superadmin authorization required'; END IF;
        NEW.decided_at:=clock_timestamp();
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER guard_manual_verification BEFORE INSERT OR UPDATE OR DELETE ON manual_verification_requests
    FOR EACH ROW EXECUTE FUNCTION guard_manual_verification();

-- The audit is generated by the database in the same transaction as the decision.
CREATE FUNCTION audit_manual_verification() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO verification_audit(process_id,event,manual_request_id,actor_member_id)
    VALUES(NEW.process_id,CASE NEW.status WHEN 'Pending' THEN 'MANUAL_REQUESTED'
        WHEN 'Approved' THEN 'MANUAL_APPROVED' ELSE 'MANUAL_REJECTED' END,NEW.id,NEW.decided_by);
    RETURN NEW;
END;
$$;
CREATE TRIGGER audit_manual_verification AFTER INSERT OR UPDATE ON manual_verification_requests
    FOR EACH ROW EXECUTE FUNCTION audit_manual_verification();

CREATE FUNCTION guard_candidate_proof() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE contact bytea; channel_name text; valid_source boolean;
BEGIN
    NEW.verified_at:=clock_timestamp();
    IF NEW.method='MANUAL' THEN
        SELECT r.contact_hash,r.channel,r.status='Approved' INTO contact,channel_name,valid_source
            FROM manual_verification_requests r WHERE r.id=NEW.manual_request_id AND r.process_id=NEW.process_id;
    ELSE
        SELECT c.contact_hash,c.channel,c.status='verified' AND c.expires_at>clock_timestamp()
            INTO contact,channel_name,valid_source FROM otp_challenges c
            WHERE c.id=NEW.challenge_id AND c.process_id=NEW.process_id
                AND c.channel=CASE NEW.method WHEN 'EMAIL_OTP' THEN 'email' ELSE 'whatsapp' END;
    END IF;
    IF valid_source IS DISTINCT FROM true OR NOT EXISTS (
        SELECT 1 FROM verification_processes p WHERE p.id=NEW.process_id
            AND NEW.expires_at<=p.expires_at AND p.expires_at>clock_timestamp()
            AND contact=CASE channel_name WHEN 'email' THEN p.email_hash ELSE p.whatsapp_hash END)
    THEN RAISE EXCEPTION 'Valid contact verification source required'; END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER guard_candidate_proof BEFORE INSERT ON candidate_verification_proofs
    FOR EACH ROW EXECUTE FUNCTION guard_candidate_proof();

CREATE FUNCTION guard_verification_consumption() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM candidate_verification_proofs p JOIN verification_processes v ON v.id=p.process_id
        WHERE p.id=NEW.proof_id AND p.process_id=NEW.process_id
            AND p.expires_at>clock_timestamp() AND v.expires_at>clock_timestamp())
    THEN RAISE EXCEPTION 'Unexpired verification required'; END IF;
    NEW.consumed_at:=clock_timestamp();
    RETURN NEW;
END;
$$;
CREATE TRIGGER guard_verification_consumption BEFORE INSERT ON registration_verifications
    FOR EACH ROW EXECUTE FUNCTION guard_verification_consumption();

COMMIT;
