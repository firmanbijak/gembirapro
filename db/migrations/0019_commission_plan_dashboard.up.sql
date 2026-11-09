BEGIN;
-- Drafts pin existing immutable rates. Editing appends a revision, never rewrites it.
CREATE TABLE commission_plan_drafts (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 package_id bigint NOT NULL REFERENCES packages(id) ON DELETE RESTRICT,
 version integer NOT NULL CHECK(version>0),
 registration_config_id bigint REFERENCES registration_commission_configs(id) ON DELETE RESTRICT,
 ro_config_id bigint REFERENCES ro_commission_configs(id) ON DELETE RESTRICT,
 sku_ref text NOT NULL CHECK(octet_length(sku_ref)<=200),
 product_type text NOT NULL CHECK(product_type IN ('PHYSICAL','DIGITAL')),
 document_ref text NOT NULL CHECK(octet_length(document_ref)<=1000),
 document_sha256 text NOT NULL CHECK(document_sha256='' OR document_sha256~'^[a-f0-9]{64}$'),
 business_approval_ref text NOT NULL CHECK(octet_length(business_approval_ref)<=1000),
 finance_approval_ref text NOT NULL CHECK(octet_length(finance_approval_ref)<=1000),
 sku_approval_ref text NOT NULL CHECK(octet_length(sku_approval_ref)<=1000),
 recorded_by bigint NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
 reason text NOT NULL CHECK(btrim(reason)<>'' AND octet_length(reason)<=1000),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(package_id,version), CHECK(num_nonnulls(registration_config_id,ro_config_id)=1)
);
CREATE TABLE commission_plan_approvals (
 draft_id bigint PRIMARY KEY REFERENCES commission_plan_drafts(id) ON DELETE RESTRICT,
 release_id bigint NOT NULL UNIQUE REFERENCES commission_plan_releases(id) ON DELETE RESTRICT,
 approved_by bigint NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
 reason text NOT NULL CHECK(btrim(reason)<>'' AND octet_length(reason)<=1000),
 approved_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE FUNCTION guard_commission_plan_draft() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE k text; BEGIN
 PERFORM id FROM packages WHERE id=NEW.package_id FOR UPDATE;
 SELECT kind INTO k FROM packages WHERE id=NEW.package_id;
 PERFORM 1 FROM verification_superadmins s JOIN members m ON m.id=s.member_id WHERE s.member_id=NEW.recorded_by AND s.enabled AND m.status='Aktif' FOR SHARE OF s,m;
 IF NOT FOUND THEN RAISE EXCEPTION 'Active Superadmin required'; END IF;
 IF NEW.version<>(SELECT coalesce(max(version),0)+1 FROM commission_plan_drafts WHERE package_id=NEW.package_id) THEN RAISE EXCEPTION 'Draft version conflict'; END IF;
 IF k='REGISTRATION' THEN
  IF NEW.ro_config_id IS NOT NULL OR NOT EXISTS(SELECT 1 FROM registration_commission_configs WHERE id=NEW.registration_config_id AND package_id=NEW.package_id) THEN RAISE EXCEPTION 'Draft package/config mismatch'; END IF;
 ELSE
  IF NEW.registration_config_id IS NOT NULL OR NOT EXISTS(SELECT 1 FROM ro_commission_configs WHERE id=NEW.ro_config_id AND package_id=NEW.package_id) THEN RAISE EXCEPTION 'Draft package/config mismatch'; END IF;
 END IF;
 NEW.recorded_at:=clock_timestamp(); RETURN NEW;
END $$;
CREATE TRIGGER commission_draft_source BEFORE INSERT ON commission_plan_drafts FOR EACH ROW EXECUTE FUNCTION guard_commission_plan_draft();
CREATE FUNCTION guard_commission_plan_approval() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM commission_plan_drafts d JOIN commission_plan_releases r ON r.package_id=d.package_id
  WHERE d.id=NEW.draft_id AND r.id=NEW.release_id AND r.enabled AND r.recorded_by=NEW.approved_by
   AND r.registration_config_id IS NOT DISTINCT FROM d.registration_config_id AND r.ro_config_id IS NOT DISTINCT FROM d.ro_config_id
   AND ROW(r.sku_ref,r.product_type,r.document_ref,encode(r.document_sha256,'hex'),r.business_approval_ref,r.finance_approval_ref,r.sku_approval_ref)
     =ROW(d.sku_ref,d.product_type,d.document_ref,d.document_sha256,d.business_approval_ref,d.finance_approval_ref,d.sku_approval_ref)
   AND d.version=(SELECT max(version) FROM commission_plan_drafts WHERE package_id=d.package_id)) THEN RAISE EXCEPTION 'Approval must match latest draft and official release'; END IF;
 PERFORM 1 FROM verification_superadmins s JOIN members m ON m.id=s.member_id WHERE s.member_id=NEW.approved_by AND s.enabled AND m.status='Aktif' FOR SHARE OF s,m;
 IF NOT FOUND THEN RAISE EXCEPTION 'Active Superadmin required'; END IF;
 NEW.approved_at:=clock_timestamp(); RETURN NEW;
END $$;
CREATE TRIGGER commission_approval_source BEFORE INSERT ON commission_plan_approvals FOR EACH ROW EXECUTE FUNCTION guard_commission_plan_approval();
CREATE TRIGGER commission_draft_history BEFORE UPDATE OR DELETE ON commission_plan_drafts FOR EACH ROW EXECUTE FUNCTION reject_p02c_history_change();
CREATE TRIGGER commission_approval_history BEFORE UPDATE OR DELETE ON commission_plan_approvals FOR EACH ROW EXECUTE FUNCTION reject_p02c_history_change();
COMMIT;
