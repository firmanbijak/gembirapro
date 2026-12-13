BEGIN;
CREATE TABLE google_oauth_settings (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 client_id text NOT NULL CHECK(length(client_id) BETWEEN 1 AND 300),
 secret_cipher bytea NOT NULL,
 enabled boolean NOT NULL,
 actor_member_id bigint NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TRIGGER google_oauth_settings_immutable BEFORE UPDATE OR DELETE ON google_oauth_settings
 FOR EACH ROW EXECUTE FUNCTION verification_immutable();
CREATE TABLE google_oauth_links (
 member_id bigint PRIMARY KEY REFERENCES login_credentials(member_id) ON DELETE RESTRICT,
 subject text NOT NULL UNIQUE CHECK(length(subject) BETWEEN 1 AND 255),
 linked_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE google_oauth_requests (
 state_hash bytea PRIMARY KEY CHECK(octet_length(state_hash)=32),
 browser_hash bytea NOT NULL CHECK(octet_length(browser_hash)=32),
 settings_id bigint NOT NULL REFERENCES google_oauth_settings(id) ON DELETE RESTRICT,
 context_cipher bytea NOT NULL,
 expires_at timestamptz NOT NULL,
 consumed_at timestamptz
);
CREATE INDEX google_oauth_requests_expiry ON google_oauth_requests(expires_at);
CREATE TABLE google_oauth_audit (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 actor_member_id bigint NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
 event text NOT NULL CHECK(event IN ('CONFIGURED','LINKED','UNLINKED')),
 settings_id bigint REFERENCES google_oauth_settings(id) ON DELETE RESTRICT,
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TRIGGER google_oauth_audit_immutable BEFORE UPDATE OR DELETE ON google_oauth_audit
 FOR EACH ROW EXECUTE FUNCTION verification_immutable();
ALTER TABLE auth_sessions DROP CONSTRAINT auth_sessions_primary_method_check;
ALTER TABLE auth_sessions ADD CONSTRAINT auth_sessions_primary_method_check
 CHECK(primary_method IN ('PASSWORD','EMAIL_CODE','ADMIN_CODE','GOOGLE'));
COMMIT;
