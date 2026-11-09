BEGIN;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM commission_plan_releases WHERE document_ref IS NULL)
  THEN RAISE EXCEPTION 'Rollback refused: direct plan history exists'; END IF;
END $$;
DROP TRIGGER commission_direct_release ON commission_plan_releases;
DROP FUNCTION guard_direct_commission_release();
ALTER TABLE commission_plan_releases
  ALTER COLUMN document_ref SET NOT NULL,
  ALTER COLUMN document_sha256 SET NOT NULL,
  ALTER COLUMN business_approval_ref SET NOT NULL,
  ALTER COLUMN finance_approval_ref SET NOT NULL,
  ALTER COLUMN sku_approval_ref SET NOT NULL;
COMMIT;
