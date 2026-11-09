BEGIN;
LOCK TABLE login_credentials,auth_sessions,login_mfa_consumptions,auth_rate_limits,auth_audit,
    verification_processes IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
    IF EXISTS(SELECT 1 FROM login_credentials) OR EXISTS(SELECT 1 FROM auth_sessions)
        OR EXISTS(SELECT 1 FROM auth_rate_limits) OR EXISTS(SELECT 1 FROM auth_audit)
        OR EXISTS(SELECT 1 FROM verification_processes WHERE purpose='login_mfa') THEN
        RAISE EXCEPTION 'Login rollback refused: credentials, sessions, audit or login challenges contain data';
    END IF;
END;
$$;
DROP TRIGGER manual_registration_purpose ON manual_verification_requests;
DROP TRIGGER consumed_registration_purpose ON registration_verifications;
DROP TABLE auth_audit;
DROP TABLE auth_rate_limits;
DROP TABLE login_mfa_consumptions;
DROP TABLE auth_sessions;
DROP TABLE login_credentials;
DROP FUNCTION guard_login_mfa_consumption();
DROP FUNCTION require_registration_verification_purpose();
DROP FUNCTION audit_login_credentials();
DROP FUNCTION guard_login_credentials();
ALTER TABLE verification_processes DROP COLUMN purpose;
COMMIT;
