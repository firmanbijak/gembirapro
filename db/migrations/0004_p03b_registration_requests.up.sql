BEGIN;

-- Only successful registrations are recorded. The request key and payload
-- fingerprint are SHA-256 hashes; voucher codes are never persisted here.
CREATE TABLE registration_requests (
    key_hash bytea PRIMARY KEY CHECK (octet_length(key_hash) = 32),
    request_hash bytea NOT NULL CHECK (octet_length(request_hash) = 32),
    registration_id bigint NOT NULL UNIQUE REFERENCES registrations (id) ON DELETE RESTRICT,
    created_at timestamptz NOT NULL DEFAULT now()
);

COMMIT;
