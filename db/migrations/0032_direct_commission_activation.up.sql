BEGIN;
-- Legacy releases retain their evidence. Direct Superadmin releases leave these
-- retired approval fields empty; no fabricated approval is written.
ALTER TABLE commission_plan_releases
  ALTER COLUMN document_ref DROP NOT NULL,
  ALTER COLUMN document_sha256 DROP NOT NULL,
  ALTER COLUMN business_approval_ref DROP NOT NULL,
  ALTER COLUMN finance_approval_ref DROP NOT NULL,
  ALTER COLUMN sku_approval_ref DROP NOT NULL;

CREATE FUNCTION guard_direct_commission_release() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.document_ref IS NULL THEN
    IF num_nonnulls(NEW.document_sha256,NEW.business_approval_ref,NEW.finance_approval_ref,NEW.sku_approval_ref)<>0
      OR NOT EXISTS (
        SELECT 1 FROM package_specs s
        WHERE s.package_id=NEW.package_id AND s.sku_ref=NEW.sku_ref
          AND s.product_type=NEW.product_type AND s.product_type='PHYSICAL'
          AND s.version=(SELECT max(version) FROM package_specs WHERE package_id=NEW.package_id)
      ) THEN RAISE EXCEPTION 'Direct plan requires current physical package SKU'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER commission_direct_release BEFORE INSERT ON commission_plan_releases
  FOR EACH ROW EXECUTE FUNCTION guard_direct_commission_release();
COMMIT;
