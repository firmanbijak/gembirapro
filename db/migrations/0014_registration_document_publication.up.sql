BEGIN;

-- Existing documents remain Draft. No prior content is declared approved.
ALTER TABLE registration_consent_documents
  ADD COLUMN title text CHECK (title IS NULL OR (btrim(title)<>'' AND octet_length(title)<=200)),
  ADD COLUMN privacy_title text CHECK (privacy_title IS NULL OR (btrim(privacy_title)<>'' AND octet_length(privacy_title)<=200)),
  ADD COLUMN status text NOT NULL DEFAULT 'Draft' CHECK (status IN ('Draft','Published')),
  ADD COLUMN published_at timestamptz,
  ADD COLUMN published_by bigint REFERENCES members(id) ON DELETE RESTRICT;
ALTER TABLE registration_consent_documents DROP CONSTRAINT registration_consent_documents_source_ref_check;
ALTER TABLE registration_consent_documents ADD CONSTRAINT registration_document_approval_check CHECK (
  (status='Draft' AND published_at IS NULL AND published_by IS NULL)
  OR (status='Published' AND title IS NOT NULL AND privacy_title IS NOT NULL
    AND btrim(source_ref)<>'' AND published_at IS NOT NULL AND published_by IS NOT NULL)
);
ALTER TABLE registration_consent_documents ADD CONSTRAINT registration_document_source_length_check CHECK (octet_length(source_ref)<=1000);
ALTER TABLE registration_configuration_audit ADD COLUMN document_snapshot jsonb;

DROP TRIGGER registration_history_immutable ON registration_consent_documents;
CREATE FUNCTION guard_registration_document() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Document history cannot be deleted'; END IF;
  IF TG_OP='UPDATE' THEN
    IF OLD.status='Published' OR EXISTS(SELECT 1 FROM registration_settings WHERE consent_document_id=OLD.id)
      OR ROW(NEW.id,NEW.version,NEW.created_by,NEW.created_at) IS DISTINCT FROM ROW(OLD.id,OLD.version,OLD.created_by,OLD.created_at)
      THEN RAISE EXCEPTION 'Published or referenced document versions are immutable'; END IF;
  END IF;
  IF NEW.status='Published' THEN
    IF NOT EXISTS(SELECT 1 FROM verification_superadmins a JOIN members m ON m.id=a.member_id
      WHERE a.member_id=NEW.published_by AND a.enabled AND m.status='Aktif') THEN
      RAISE EXCEPTION 'An active Superadmin must publish the document';
    END IF;
    NEW.published_at:=clock_timestamp();
  ELSE NEW.published_at:=NULL; NEW.published_by:=NULL;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER registration_document_guard BEFORE INSERT OR UPDATE OR DELETE ON registration_consent_documents
FOR EACH ROW EXECUTE FUNCTION guard_registration_document();

COMMIT;
