BEGIN;
DO $$BEGIN
  IF EXISTS(SELECT 1 FROM registration_consent_documents WHERE title IS NOT NULL OR privacy_title IS NOT NULL OR status='Published')
    OR EXISTS(SELECT 1 FROM registration_configuration_audit WHERE document_snapshot IS NOT NULL) THEN
    RAISE EXCEPTION 'Rollback refuses to discard document publication or draft audit history';
  END IF;
END$$;
DROP TRIGGER registration_document_guard ON registration_consent_documents;
DROP FUNCTION guard_registration_document();
CREATE TRIGGER registration_history_immutable BEFORE UPDATE OR DELETE ON registration_consent_documents
FOR EACH ROW EXECUTE FUNCTION protect_registration_configuration();
ALTER TABLE registration_configuration_audit DROP COLUMN document_snapshot;
ALTER TABLE registration_consent_documents
  DROP CONSTRAINT registration_document_approval_check,
  DROP CONSTRAINT registration_document_source_length_check,
  DROP COLUMN title,DROP COLUMN privacy_title,DROP COLUMN status,DROP COLUMN published_at,DROP COLUMN published_by;
ALTER TABLE registration_consent_documents ADD CONSTRAINT registration_consent_documents_source_ref_check
  CHECK (btrim(source_ref)<>'' AND octet_length(source_ref)<=1000);
COMMIT;
