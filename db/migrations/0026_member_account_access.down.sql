BEGIN;
LOCK TABLE account_access_requests,account_access_audit,member_account_onboarding,account_access_consumptions IN ACCESS EXCLUSIVE MODE;
DO $$BEGIN
 IF EXISTS(SELECT 1 FROM account_access_requests) OR EXISTS(SELECT 1 FROM account_access_audit)
 OR EXISTS(SELECT 1 FROM member_account_onboarding) OR EXISTS(SELECT 1 FROM account_access_consumptions)
 OR EXISTS(SELECT 1 FROM verification_processes WHERE purpose IN ('member_access','account_email'))
 OR EXISTS(SELECT 1 FROM auth_sessions WHERE primary_method<>'PASSWORD')
 OR EXISTS(SELECT 1 FROM candidate_verification_proofs WHERE method='ADMIN_ACCESS_CODE')
 OR EXISTS(SELECT 1 FROM login_credentials WHERE password_hash IS NULL AND (enabled OR role<>'Member' OR mfa_enabled))
 THEN RAISE EXCEPTION 'Account access rollback refused: accounts or history exist'; END IF;
END $$;
CREATE OR REPLACE FUNCTION guard_candidate_proof() RETURNS trigger LANGUAGE plpgsql AS $$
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
ALTER TABLE candidate_verification_proofs DROP CONSTRAINT candidate_verification_proofs_method_check;
ALTER TABLE candidate_verification_proofs ADD CONSTRAINT candidate_verification_proofs_method_check CHECK(method IN ('EMAIL_OTP','WHATSAPP_OTP','MANUAL'));
DROP TABLE account_access_audit,account_access_consumptions,member_account_onboarding,account_access_requests;
DROP FUNCTION guard_account_access_consumption();
ALTER TABLE auth_sessions DROP COLUMN primary_method;
ALTER TABLE verification_processes DROP CONSTRAINT verification_processes_purpose_check;
ALTER TABLE verification_processes ADD CONSTRAINT verification_processes_purpose_check CHECK(purpose IN ('registration','login_mfa','crm_capture'));
ALTER TABLE login_credentials DROP CONSTRAINT pending_login_password_check;
ALTER TABLE login_credentials ADD CONSTRAINT pending_login_password_check CHECK
 (password_hash IS NOT NULL OR (NOT enabled AND role='Member' AND NOT mfa_enabled));
COMMIT;
