BEGIN;
DO $$BEGIN
  IF EXISTS(SELECT 1 FROM registration_consent_documents) OR EXISTS(SELECT 1 FROM registration_settings)
    OR EXISTS(SELECT 1 FROM registration_package_groups) OR EXISTS(SELECT 1 FROM registration_configuration_audit)
    OR EXISTS(SELECT 1 FROM registration_voucher_grants) OR EXISTS(SELECT 1 FROM registration_voucher_grant_audit) THEN
    RAISE EXCEPTION 'Rollback refuses to discard registration configuration or authorization history';
  END IF;
END$$;
DROP TABLE registration_voucher_grant_audit;
DROP TABLE registration_voucher_grants;
DROP FUNCTION guard_registration_voucher_grant();
DROP TABLE registration_configuration_audit;
DROP TABLE registration_package_groups;
DROP TABLE registration_settings;
DROP TABLE registration_consent_documents;
DROP FUNCTION protect_registration_configuration();
COMMIT;
