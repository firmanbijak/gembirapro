BEGIN;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM registration_submissions) OR EXISTS(SELECT 1 FROM registration_verifications WHERE source='DIRECT_SUBMISSION')
  OR EXISTS(SELECT 1 FROM login_credentials WHERE contact_verification_ref='')
 THEN RAISE EXCEPTION 'Rollback refused: direct registration/contact history exists'; END IF;
END;$$;
DROP TRIGGER direct_registration_contact_conversion ON account_access_consumptions;
DROP FUNCTION direct_registration_contact_conversion();
CREATE OR REPLACE FUNCTION crm_registration_matches(lead bigint, registration bigint) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS(SELECT 1 FROM crm_leads l JOIN members m ON m.sponsor_id=l.owner_member_id
    JOIN registrations r ON r.member_id=m.id AND r.id=registration
    JOIN registration_verifications rv ON rv.registration_id=r.id
    JOIN verification_processes p ON p.id=rv.process_id AND p.purpose='registration' AND p.email_hash=l.email_hash
    JOIN candidate_verification_proofs proof ON proof.id=rv.proof_id
    LEFT JOIN manual_verification_requests manual ON manual.id=proof.manual_request_id
    JOIN vouchers v ON v.id=r.voucher_id AND v.payment_confirmed_at IS NOT NULL
    JOIN voucher_redemptions redeem ON redeem.registration_id=r.id AND redeem.voucher_id=v.id
    JOIN orders o ON o.id=r.order_id AND o.member_id=m.id AND o.kind='REGISTRATION'
    JOIN order_shipments shipment ON shipment.order_id=o.id AND shipment.voucher_id=v.id
    JOIN registration_consents consent ON consent.registration_id=r.id
    WHERE l.id=lead AND m.status='Aktif'
      AND (proof.method='EMAIL_OTP' OR proof.method='MANUAL' AND manual.channel='email' AND manual.status='Approved'));
$$;
CREATE OR REPLACE FUNCTION guard_verification_consumption() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM candidate_verification_proofs p JOIN verification_processes v ON v.id=p.process_id
        WHERE p.id=NEW.proof_id AND p.process_id=NEW.process_id
            AND p.expires_at>clock_timestamp() AND v.expires_at>clock_timestamp())
    THEN RAISE EXCEPTION 'Unexpired verification required'; END IF;
    NEW.consumed_at:=clock_timestamp();
    RETURN NEW;
END;
$$;
ALTER TABLE login_credentials DROP CONSTRAINT login_credentials_contact_verification_ref_check;
ALTER TABLE login_credentials ADD CONSTRAINT login_credentials_contact_verification_ref_check
 CHECK(octet_length(btrim(contact_verification_ref)) BETWEEN 1 AND 1000);
ALTER TABLE registration_verifications DROP CONSTRAINT registration_contact_proof_source_check,DROP COLUMN source,ALTER COLUMN proof_id SET NOT NULL;
DROP TABLE registration_submissions;
COMMIT;
