BEGIN;
-- Direct registration is NOT a contact verification. Legacy proofs remain intact.
CREATE TABLE registration_submissions (
 key_hash bytea PRIMARY KEY CHECK(octet_length(key_hash)=32),
 request_hash bytea NOT NULL CHECK(octet_length(request_hash)=32),
 process_id uuid NOT NULL UNIQUE REFERENCES verification_processes(id) ON DELETE RESTRICT,
 voucher_id bigint NOT NULL REFERENCES vouchers(id) ON DELETE RESTRICT,
 encrypted_context text NOT NULL CHECK(length(encrypted_context) BETWEEN 1 AND 3500),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TRIGGER registration_submissions_immutable BEFORE UPDATE OR DELETE ON registration_submissions
 FOR EACH ROW EXECUTE FUNCTION verification_immutable();
ALTER TABLE registration_verifications ALTER COLUMN proof_id DROP NOT NULL,
 ADD COLUMN source text NOT NULL DEFAULT 'CONTACT_PROOF' CHECK(source IN ('CONTACT_PROOF','DIRECT_SUBMISSION')),
 ADD CONSTRAINT registration_contact_proof_source_check CHECK(
  (source='CONTACT_PROOF' AND proof_id IS NOT NULL) OR(source='DIRECT_SUBMISSION' AND proof_id IS NULL));
ALTER TABLE login_credentials DROP CONSTRAINT login_credentials_contact_verification_ref_check;
ALTER TABLE login_credentials ADD CONSTRAINT login_credentials_contact_verification_ref_check CHECK(
 octet_length(btrim(contact_verification_ref)) BETWEEN 1 AND 1000
 OR(contact_verification_ref='' AND role='Member' AND password_hash IS NULL));

CREATE OR REPLACE FUNCTION guard_verification_consumption() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.source='DIRECT_SUBMISSION' THEN
  IF NEW.proof_id IS NOT NULL OR NOT EXISTS(
    SELECT 1 FROM registration_submissions i JOIN verification_processes p ON p.id=i.process_id
    JOIN registrations r ON r.id=NEW.registration_id AND r.voucher_id=i.voucher_id
    JOIN voucher_redemptions v ON v.registration_id=r.id AND v.voucher_id=i.voucher_id AND v.redeem_authority='SECRET_CODE'
    JOIN registration_consents rc ON rc.registration_id=r.id
    JOIN consent_records c ON c.id=rc.consent_record_id AND c.subject_hash=p.subject_hash
    WHERE i.process_id=NEW.process_id AND p.purpose='registration' AND p.expires_at>clock_timestamp())
   THEN RAISE EXCEPTION 'Valid direct submission, paid secret redemption and consent required'; END IF;
 ELSE
  IF NOT EXISTS(SELECT 1 FROM candidate_verification_proofs p JOIN verification_processes v ON v.id=p.process_id
   WHERE p.id=NEW.proof_id AND p.process_id=NEW.process_id AND p.expires_at>clock_timestamp() AND v.expires_at>clock_timestamp())
   THEN RAISE EXCEPTION 'Unexpired verification required'; END IF;
 END IF;
 NEW.consumed_at:=clock_timestamp(); RETURN NEW;
END;$$;
CREATE OR REPLACE FUNCTION crm_registration_matches(lead bigint, registration bigint) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS(SELECT 1 FROM crm_leads l JOIN members m ON m.sponsor_id=l.owner_member_id
    JOIN registrations r ON r.member_id=m.id AND r.id=registration
    JOIN registration_verifications rv ON rv.registration_id=r.id
    JOIN verification_processes p ON p.id=rv.process_id AND p.purpose='registration' AND p.email_hash=l.email_hash
    LEFT JOIN candidate_verification_proofs proof ON proof.id=rv.proof_id
    LEFT JOIN manual_verification_requests manual ON manual.id=proof.manual_request_id
    JOIN vouchers v ON v.id=r.voucher_id AND v.payment_confirmed_at IS NOT NULL
    JOIN voucher_redemptions redeem ON redeem.registration_id=r.id AND redeem.voucher_id=v.id
    JOIN orders o ON o.id=r.order_id AND o.member_id=m.id AND o.kind='REGISTRATION'
    JOIN order_shipments shipment ON shipment.order_id=o.id AND shipment.voucher_id=v.id
    JOIN registration_consents consent ON consent.registration_id=r.id
    WHERE l.id=lead AND m.status='Aktif'
      AND (proof.method='EMAIL_OTP' OR proof.method='MANUAL' AND manual.channel='email' AND manual.status='Approved'
       OR rv.source='DIRECT_SUBMISSION' AND EXISTS(
        SELECT 1 FROM member_account_onboarding onboarding
        JOIN account_access_requests access ON access.member_id=onboarding.member_id
        JOIN account_access_consumptions used ON used.request_id=access.id
        JOIN candidate_verification_proofs email_proof ON email_proof.id=used.proof_id AND email_proof.method='EMAIL_OTP'
        JOIN verification_processes contact ON contact.id=email_proof.process_id AND contact.purpose='member_access'
        WHERE onboarding.registration_id=r.id AND onboarding.member_id=m.id
         AND access.purpose='LOGIN' AND contact.email_hash=l.email_hash)));
$$;
-- A direct registration does not match CRM Email until an actual Email login
-- proof is consumed for that same member. Operator access codes do not qualify.
CREATE FUNCTION direct_registration_contact_conversion() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE registration bigint; sponsor bigint; verified_email_hash bytea;
BEGIN
 IF EXISTS(SELECT 1 FROM candidate_verification_proofs WHERE id=NEW.proof_id AND method='EMAIL_OTP') THEN
  SELECT o.registration_id,m.sponsor_id,p.email_hash INTO registration,sponsor,verified_email_hash
   FROM member_account_onboarding o JOIN account_access_requests a ON a.member_id=o.member_id
   JOIN registrations r ON r.id=o.registration_id JOIN members m ON m.id=r.member_id
   JOIN candidate_verification_proofs proof ON proof.id=NEW.proof_id
   JOIN verification_processes p ON p.id=proof.process_id
   WHERE a.id=NEW.request_id;
  IF registration IS NOT NULL THEN
   UPDATE crm_leads l SET stage='REGISTERED',registration_id=registration
    WHERE l.owner_member_id=sponsor AND l.email_hash=verified_email_hash
     AND l.stage<>'REGISTERED' AND crm_registration_matches(l.id,registration);
  END IF;
 END IF;
 RETURN NEW;
END;$$;
CREATE TRIGGER direct_registration_contact_conversion AFTER INSERT ON account_access_consumptions
 FOR EACH ROW EXECUTE FUNCTION direct_registration_contact_conversion();
COMMIT;
