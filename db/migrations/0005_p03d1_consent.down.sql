BEGIN;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM consent_records)
       OR EXISTS (SELECT 1 FROM registration_consents) THEN
        RAISE EXCEPTION 'P03-D1 rollback refused: consent evidence contains data';
    END IF;
END;
$$;

DROP TABLE registration_consents;
DROP TABLE consent_records;
DROP FUNCTION protect_consent_evidence();
DROP FUNCTION stamp_consent_acceptance();

COMMIT;
