BEGIN;

-- Only trusted server code writes evidence. Subject references are issuer-scoped
-- identifiers, hashed by the server; no contact details or bearer tokens here.
CREATE TABLE consent_records (
    id uuid PRIMARY KEY,
    subject_hash bytea NOT NULL CHECK (octet_length(subject_hash) = 32),
    consent_version text NOT NULL CHECK (
        consent_version = btrim(consent_version)
        AND octet_length(consent_version) BETWEEN 1 AND 100
    ),
    accepted_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX consent_records_subject_version_idx
    ON consent_records (subject_hash, consent_version);

CREATE TABLE registration_consents (
    registration_id bigint PRIMARY KEY REFERENCES registrations (id) ON DELETE RESTRICT,
    consent_record_id uuid NOT NULL REFERENCES consent_records (id) ON DELETE RESTRICT
);

CREATE INDEX registration_consents_record_idx ON registration_consents (consent_record_id);

-- The database supplies the time even if a caller sends its own timestamp.
CREATE FUNCTION stamp_consent_acceptance() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    NEW.accepted_at := clock_timestamp();
    RETURN NEW;
END;
$$;

CREATE TRIGGER consent_records_server_time
BEFORE INSERT ON consent_records
FOR EACH ROW EXECUTE FUNCTION stamp_consent_acceptance();

CREATE FUNCTION protect_consent_evidence() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Consent evidence cannot be modified';
END;
$$;

CREATE TRIGGER consent_records_immutable
BEFORE UPDATE OR DELETE ON consent_records
FOR EACH ROW EXECUTE FUNCTION protect_consent_evidence();

CREATE TRIGGER registration_consents_immutable
BEFORE UPDATE OR DELETE ON registration_consents
FOR EACH ROW EXECUTE FUNCTION protect_consent_evidence();

COMMIT;
