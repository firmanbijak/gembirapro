BEGIN;
LOCK TABLE verification_processes,verification_superadmins,verification_rate_limits,otp_challenges,
    manual_verification_requests,candidate_verification_proofs,registration_verifications,verification_audit
    IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM verification_processes) OR EXISTS (SELECT 1 FROM verification_superadmins)
        OR EXISTS (SELECT 1 FROM verification_rate_limits) THEN
        RAISE EXCEPTION 'Verification rollback refused: records contain data';
    END IF;
END;
$$;
DROP TABLE verification_audit;
DROP TABLE registration_verifications;
DROP TABLE candidate_verification_proofs;
DROP TABLE manual_verification_requests;
DROP TABLE otp_challenges;
DROP TABLE verification_rate_limits;
DROP TABLE verification_processes;
DROP TABLE verification_superadmins;
DROP FUNCTION guard_candidate_proof();
DROP FUNCTION audit_manual_verification();
DROP FUNCTION guard_manual_verification();
DROP FUNCTION verification_immutable();
DROP FUNCTION verification_server_time();
DROP FUNCTION guard_verification_consumption();
COMMIT;
