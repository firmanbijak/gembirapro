BEGIN;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM crm_leads) OR EXISTS(SELECT 1 FROM crm_message_templates)
    OR EXISTS(SELECT 1 FROM crm_requests) OR EXISTS(SELECT 1 FROM verification_processes WHERE purpose='crm_capture')
    THEN RAISE EXCEPTION 'Rollback refused: CRM data or evidence exists'; END IF;
END $$;
DROP TRIGGER crm_registration_conversion ON registration_verifications;
DROP FUNCTION crm_convert_registered();
DROP TABLE crm_capture_receipts;
DROP TABLE crm_requests;
DROP TABLE crm_message_templates;
DROP TABLE crm_followups;
DROP TABLE crm_activities;
DROP TABLE crm_leads;
DROP FUNCTION guard_crm_capture();
DROP FUNCTION audit_crm_capture();
DROP FUNCTION guard_crm_followup();
DROP FUNCTION audit_crm_followup();
DROP FUNCTION guard_crm_lead();
DROP FUNCTION audit_crm_lead();
DROP FUNCTION crm_registration_matches(bigint,bigint);
ALTER TABLE verification_processes DROP CONSTRAINT verification_processes_purpose_check;
ALTER TABLE verification_processes ADD CONSTRAINT verification_processes_purpose_check CHECK(purpose IN ('registration','login_mfa'));
COMMIT;
