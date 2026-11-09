BEGIN;
-- Never discard recovery history to roll back.
DO $$BEGIN IF EXISTS(SELECT 1 FROM account_access_requests WHERE kind='PASSWORD_RECOVERY') THEN RAISE EXCEPTION 'Recovery history exists; rollback refused'; END IF; END$$;
ALTER TABLE account_access_requests DROP CONSTRAINT password_recovery_source_check;
ALTER TABLE account_access_requests DROP CONSTRAINT account_access_requests_kind_check;
ALTER TABLE account_access_requests ADD CONSTRAINT account_access_requests_kind_check CHECK(kind IN ('WELCOME','LOGIN','EMAIL_CHANGE'));
CREATE OR REPLACE FUNCTION guard_account_access_consumption() RETURNS trigger LANGUAGE plpgsql AS $$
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
COMMIT;
