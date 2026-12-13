BEGIN;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM google_oauth_settings) OR EXISTS(SELECT 1 FROM google_oauth_links)
 OR EXISTS(SELECT 1 FROM google_oauth_requests) OR EXISTS(SELECT 1 FROM google_oauth_audit)
 OR EXISTS(SELECT 1 FROM auth_sessions WHERE primary_method='GOOGLE')
 THEN RAISE EXCEPTION 'Google OAuth history exists; rollback refused'; END IF;
END $$;
DROP TABLE google_oauth_audit,google_oauth_requests,google_oauth_links,google_oauth_settings;
ALTER TABLE auth_sessions DROP CONSTRAINT auth_sessions_primary_method_check;
ALTER TABLE auth_sessions ADD CONSTRAINT auth_sessions_primary_method_check
 CHECK(primary_method IN ('PASSWORD','EMAIL_CODE','ADMIN_CODE'));
COMMIT;
