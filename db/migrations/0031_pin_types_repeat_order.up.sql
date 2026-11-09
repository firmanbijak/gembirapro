BEGIN;

-- Business values are configured by a real Superadmin. No sample price or PIN is seeded.
CREATE TABLE pin_types (
  code text NOT NULL CHECK (code ~ '^[A-Za-z0-9._:-]{1,100}$'),
  version integer NOT NULL CHECK (version > 0),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 200),
  value_idr bigint NOT NULL CHECK (value_idr > 0),
  enabled boolean NOT NULL,
  configured_by bigint NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (code, version)
);
CREATE FUNCTION pin_config_immutable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  RAISE EXCEPTION 'PIN configuration history is immutable';
END $$;
CREATE FUNCTION pin_config_superadmin() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  IF NOT EXISTS(SELECT 1 FROM verification_superadmins a JOIN members m ON m.id=a.member_id
    WHERE a.member_id=NEW.configured_by AND a.enabled AND m.status='Aktif')
  THEN RAISE EXCEPTION 'Active Superadmin required for PIN configuration'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER pin_types_immutable BEFORE UPDATE OR DELETE ON pin_types
  FOR EACH ROW EXECUTE FUNCTION pin_config_immutable();
CREATE TRIGGER pin_types_admin BEFORE INSERT ON pin_types
  FOR EACH ROW EXECUTE FUNCTION pin_config_superadmin();
-- New compatibility records depend on PIN type, not on a price offer.
ALTER TABLE registration_package_groups ALTER COLUMN purchase_group_id DROP NOT NULL;

-- The purchase offer keeps the type/version/value at the time of configuration.
ALTER TABLE voucher_purchase_groups ADD COLUMN pin_type_version integer,
  ADD COLUMN pin_value_idr bigint CHECK (pin_value_idr > 0),
  ADD CONSTRAINT voucher_purchase_group_type_fk FOREIGN KEY (value_group_ref,pin_type_version)
    REFERENCES pin_types(code,version) ON DELETE RESTRICT,
  ADD CONSTRAINT voucher_purchase_group_type_pair CHECK ((pin_type_version IS NULL) = (pin_value_idr IS NULL));

CREATE TABLE package_specs (
  package_id bigint NOT NULL REFERENCES packages(id) ON DELETE RESTRICT,
  version integer NOT NULL CHECK (version > 0),
  sku_ref text NOT NULL CHECK (length(btrim(sku_ref)) BETWEEN 1 AND 200),
  contents text NOT NULL CHECK (length(btrim(contents)) BETWEEN 1 AND 4000),
  value_idr bigint NOT NULL CHECK (value_idr > 0),
  product_type text NOT NULL CHECK (product_type IN ('PHYSICAL','DIGITAL')),
  configured_by bigint NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (package_id,version)
);
CREATE TRIGGER package_specs_immutable BEFORE UPDATE OR DELETE ON package_specs
  FOR EACH ROW EXECUTE FUNCTION pin_config_immutable();
CREATE TRIGGER package_specs_admin BEFORE INSERT ON package_specs
  FOR EACH ROW EXECUTE FUNCTION pin_config_superadmin();

-- Registration keeps its existing mapping; RO uses the same PIN-type code.
CREATE TABLE ro_pin_package_links (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  pin_type_code text NOT NULL,
  pin_type_version integer NOT NULL,
  package_id bigint NOT NULL,
  package_kind text NOT NULL DEFAULT 'RO' CHECK (package_kind='RO'),
  enabled boolean NOT NULL,
  configured_by bigint NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY(pin_type_code,pin_type_version) REFERENCES pin_types(code,version) ON DELETE RESTRICT,
  FOREIGN KEY(package_id,package_kind) REFERENCES packages(id,kind) ON DELETE RESTRICT
);
CREATE INDEX ro_pin_package_links_latest ON ro_pin_package_links(pin_type_code,package_id,id DESC);
CREATE TRIGGER ro_pin_package_links_immutable BEFORE UPDATE OR DELETE ON ro_pin_package_links
  FOR EACH ROW EXECUTE FUNCTION pin_config_immutable();
CREATE TRIGGER ro_pin_package_links_admin BEFORE INSERT ON ro_pin_package_links
  FOR EACH ROW EXECUTE FUNCTION pin_config_superadmin();

-- Existing operations audit requires a numeric entity ID; a PIN type is
-- identified by a text code. Keep those historical records untouched.
CREATE TABLE pin_configuration_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_member_id bigint NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  entity_type text NOT NULL CHECK(entity_type IN ('PIN_TYPE','PACKAGE_SPEC','RO_COMPATIBILITY')),
  entity_ref text NOT NULL CHECK(length(btrim(entity_ref)) BETWEEN 1 AND 200),
  after_snapshot jsonb NOT NULL,
  reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 1000),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX pin_configuration_audit_ref_idx ON pin_configuration_audit(entity_type,entity_ref,id DESC);
CREATE TRIGGER pin_configuration_audit_immutable BEFORE UPDATE OR DELETE ON pin_configuration_audit
  FOR EACH ROW EXECUTE FUNCTION pin_config_immutable();

CREATE TABLE ro_pin_redemptions (
  voucher_id bigint PRIMARY KEY REFERENCES vouchers(id) ON DELETE RESTRICT,
  order_id bigint NOT NULL UNIQUE,
  member_id bigint NOT NULL,
  order_kind text NOT NULL DEFAULT 'RO' CHECK (order_kind='RO'),
  payment_id bigint NOT NULL REFERENCES payments(id) ON DELETE RESTRICT,
  pin_type_code text NOT NULL,
  pin_type_version integer NOT NULL,
  pin_value_idr bigint NOT NULL CHECK (pin_value_idr>0),
  package_spec_version integer NOT NULL,
  redeemed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY(order_id,member_id,order_kind) REFERENCES orders(id,member_id,kind) ON DELETE RESTRICT,
  FOREIGN KEY(pin_type_code,pin_type_version) REFERENCES pin_types(code,version) ON DELETE RESTRICT
);
CREATE INDEX ro_pin_redemptions_member_idx ON ro_pin_redemptions(member_id,order_id DESC);
CREATE TRIGGER ro_pin_redemptions_immutable BEFORE UPDATE OR DELETE ON ro_pin_redemptions
  FOR EACH ROW EXECUTE FUNCTION pin_config_immutable();
CREATE TABLE ro_pin_requests (
  member_id bigint NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  key_hash bytea NOT NULL CHECK(octet_length(key_hash)=32),
  voucher_id bigint NOT NULL REFERENCES ro_pin_redemptions(voucher_id) ON DELETE RESTRICT,
  package_id bigint NOT NULL REFERENCES packages(id) ON DELETE RESTRICT,
  order_id bigint NOT NULL UNIQUE REFERENCES orders(id) ON DELETE RESTRICT,
  PRIMARY KEY(member_id,key_hash)
);
CREATE TRIGGER ro_pin_requests_immutable BEFORE UPDATE OR DELETE ON ro_pin_requests
  FOR EACH ROW EXECUTE FUNCTION pin_config_immutable();

-- All redemptions serialize on the voucher row. A registration and RO cannot
-- consume the same PIN, even in two concurrent transactions.
CREATE OR REPLACE FUNCTION check_voucher_redemption() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE confirmed_at timestamptz; blocked_time timestamptz;
BEGIN
  SELECT payment_confirmed_at,blocked_at INTO confirmed_at,blocked_time
    FROM vouchers WHERE id=NEW.voucher_id FOR UPDATE;
  IF NOT FOUND OR confirmed_at IS NULL OR blocked_time IS NOT NULL
    OR EXISTS(SELECT 1 FROM ro_pin_redemptions WHERE voucher_id=NEW.voucher_id) THEN
    RAISE EXCEPTION 'PIN is not available';
  END IF;
  RETURN NEW;
END $$;

CREATE FUNCTION guard_ro_pin_redemption() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v vouchers%ROWTYPE; owner_id bigint; offer record; item record; spec record;
BEGIN
  SELECT * INTO v FROM vouchers WHERE id=NEW.voucher_id FOR UPDATE;
  IF NOT FOUND OR v.payment_confirmed_at IS NULL OR v.blocked_at IS NOT NULL
     OR EXISTS(SELECT 1 FROM voucher_redemptions WHERE voucher_id=NEW.voucher_id) THEN
    RAISE EXCEPTION 'PIN is not available'; END IF;
  SELECT owner_member_id INTO owner_id FROM voucher_ownerships WHERE voucher_id=v.id FOR UPDATE;
  IF owner_id IS DISTINCT FROM NEW.member_id OR NOT EXISTS(
    SELECT 1 FROM members WHERE id=NEW.member_id AND status='Aktif') THEN
    RAISE EXCEPTION 'Active PIN owner required'; END IF;
  SELECT g.*,p.id AS source_payment_id INTO offer FROM voucher_purchase_issuances i
    JOIN payments p ON p.id=i.payment_id AND p.order_id=i.order_id
    JOIN orders source ON source.id=i.order_id AND source.status='paid'
    JOIN voucher_purchase_details d ON d.order_id=i.order_id
    JOIN voucher_purchase_groups g ON g.id=d.group_id
    WHERE i.voucher_id=v.id AND p.verified_at IS NOT NULL AND p.currency='IDR'
      AND p.amount_idr=g.payable_total_idr
      AND EXISTS(SELECT 1 FROM payment_events e WHERE e.payment_id=p.id AND e.provider=p.provider);
  IF NOT FOUND OR offer.source_payment_id<>NEW.payment_id OR offer.value_group_ref<>NEW.pin_type_code
    OR offer.pin_type_version IS DISTINCT FROM NEW.pin_type_version
    OR offer.pin_value_idr IS DISTINCT FROM NEW.pin_value_idr THEN
    RAISE EXCEPTION 'Verified PIN payment and type required'; END IF;
  SELECT s.* INTO spec FROM orders o JOIN package_specs s ON s.package_id=o.package_id
    WHERE o.id=NEW.order_id AND o.member_id=NEW.member_id AND o.kind='RO' AND o.status='paid'
      AND s.version=NEW.package_spec_version AND s.value_idr=NEW.pin_value_idr;
  IF NOT FOUND OR spec.product_type<>'PHYSICAL' OR NOT EXISTS(
    SELECT 1 FROM packages p WHERE p.id=spec.package_id AND p.is_active) OR EXISTS(
    SELECT 1 FROM package_specs newer WHERE newer.package_id=spec.package_id AND newer.version>spec.version)
    OR NOT EXISTS(
    SELECT 1 FROM ro_pin_package_links l WHERE l.pin_type_code=NEW.pin_type_code
      AND l.package_id=spec.package_id AND l.enabled
      AND l.id=(SELECT max(id) FROM ro_pin_package_links WHERE pin_type_code=l.pin_type_code AND package_id=l.package_id)) THEN
    RAISE EXCEPTION 'RO package incompatible with PIN'; END IF;
  SELECT * INTO item FROM order_items WHERE order_id=NEW.order_id;
  IF NOT FOUND OR item.sku_ref<>spec.sku_ref OR item.quantity<>1 OR item.product_type_snapshot<>spec.product_type
    OR EXISTS(SELECT 1 FROM order_items WHERE order_id=NEW.order_id AND id<>item.id) THEN
    RAISE EXCEPTION 'RO product snapshot mismatch'; END IF;
  NEW.redeemed_at:=clock_timestamp(); RETURN NEW;
END $$;
CREATE TRIGGER ro_pin_redemptions_guard BEFORE INSERT ON ro_pin_redemptions
  FOR EACH ROW EXECUTE FUNCTION guard_ro_pin_redemption();

-- Existing shipping table also stores RO. Registration-specific FKs continue
-- to enforce registration rows; a separate nullable key marks RO rows.
ALTER TABLE order_shipments ALTER COLUMN voucher_id DROP NOT NULL;
ALTER TABLE order_shipments ADD COLUMN ro_voucher_id bigint UNIQUE REFERENCES ro_pin_redemptions(voucher_id) ON DELETE RESTRICT;
ALTER TABLE order_shipments ADD COLUMN package_name_snapshot text;
ALTER TABLE order_shipments ADD CONSTRAINT order_shipments_pin_use CHECK(num_nonnulls(voucher_id,ro_voucher_id)=1);
CREATE FUNCTION guard_ro_shipment() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  IF TG_OP='UPDATE' AND (NEW.ro_voucher_id IS DISTINCT FROM OLD.ro_voucher_id
    OR NEW.package_name_snapshot IS DISTINCT FROM OLD.package_name_snapshot) THEN
    RAISE EXCEPTION 'RO shipping reference is immutable'; END IF;
  IF NEW.ro_voucher_id IS NOT NULL AND (NEW.package_name_snapshot IS NULL OR btrim(NEW.package_name_snapshot)='')
  THEN RAISE EXCEPTION 'RO package name snapshot required'; END IF;
  IF NEW.ro_voucher_id IS NOT NULL AND NOT EXISTS(
    SELECT 1 FROM ro_pin_redemptions r WHERE r.voucher_id=NEW.ro_voucher_id
      AND r.order_id=NEW.order_id AND r.member_id=NEW.recipient_member_id) THEN
    RAISE EXCEPTION 'RO shipment requires matching redemption'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER order_shipments_ro_guard BEFORE INSERT OR UPDATE OR DELETE ON order_shipments
  FOR EACH ROW EXECUTE FUNCTION guard_ro_shipment();
CREATE FUNCTION require_ro_pin_shipment() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  IF NOT EXISTS(SELECT 1 FROM order_shipments WHERE order_id=NEW.order_id AND ro_voucher_id=NEW.voucher_id)
  THEN RAISE EXCEPTION 'RO PIN redemption requires one shipment'; END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER ro_pin_shipment_complete AFTER INSERT ON ro_pin_redemptions
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION require_ro_pin_shipment();

-- The existing ownership trigger also runs for transfers. This extra guard
-- prevents a redeemed RO PIN from moving to another wallet.
CREATE FUNCTION reject_ro_pin_transfer() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  IF TG_OP='UPDATE' AND NEW.owner_member_id IS DISTINCT FROM OLD.owner_member_id
    AND EXISTS(SELECT 1 FROM ro_pin_redemptions WHERE voucher_id=NEW.voucher_id)
  THEN RAISE EXCEPTION 'Redeemed RO PIN cannot be transferred'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER voucher_ownerships_ro_guard BEFORE UPDATE ON voucher_ownerships
  FOR EACH ROW EXECUTE FUNCTION reject_ro_pin_transfer();

-- O-009: a verified, paid PIN is the payment source for this product RO.
-- Purchase or transfer alone never enters product_sale_events.
CREATE OR REPLACE FUNCTION registration_product_receipt(target_order bigint) RETURNS TABLE(payment_id bigint) LANGUAGE sql STABLE AS $$
 SELECT p.id FROM registrations r JOIN members m ON m.id=r.member_id AND m.status='Aktif'
 JOIN voucher_redemptions v ON v.registration_id=r.id AND v.voucher_id=r.voucher_id AND v.redeemed_by_member_id=r.member_id
 JOIN registration_verifications verified ON verified.registration_id=r.id JOIN registration_consents c ON c.registration_id=r.id
 JOIN order_shipments s ON s.order_id=r.order_id AND s.voucher_id=r.voucher_id
 JOIN voucher_purchase_issuances i ON i.voucher_id=r.voucher_id JOIN payments p ON p.id=i.payment_id AND p.order_id=i.order_id
 JOIN voucher_purchase_details d ON d.order_id=i.order_id JOIN voucher_purchase_groups g ON g.id=d.group_id
 JOIN orders paid ON paid.id=i.order_id
 WHERE r.order_id=target_order AND p.currency='IDR' AND p.amount_idr=g.payable_total_idr AND p.verified_at IS NOT NULL AND paid.status='paid'
 AND EXISTS(SELECT 1 FROM payment_events e WHERE e.payment_id=p.id AND e.provider=p.provider)
 AND coalesce((SELECT enabled FROM registration_package_groups map WHERE map.package_id=s.package_id AND map.value_group_ref=g.value_group_ref ORDER BY id DESC LIMIT 1),false)
 AND (g.pin_type_version IS NULL OR EXISTS(
   SELECT 1 FROM package_specs spec WHERE spec.package_id=s.package_id AND spec.value_idr=g.pin_value_idr
     AND spec.version=(SELECT max(version) FROM package_specs WHERE package_id=s.package_id)))
$$;
CREATE OR REPLACE FUNCTION check_product_sale_event() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE o orders%ROWTYPE; plan commission_plan_releases%ROWTYPE; BEGIN
 SELECT * INTO o FROM orders WHERE id=NEW.order_id FOR UPDATE;
 PERFORM id FROM packages WHERE id=o.package_id FOR SHARE;
 IF o.kind='REGISTRATION' THEN
  IF o.status<>'created' OR NOT EXISTS(SELECT 1 FROM registration_product_receipt(o.id)) THEN RAISE EXCEPTION 'Completed paid registration required'; END IF;
 ELSIF o.kind='RO' THEN
  IF o.status<>'paid' OR NOT (
    EXISTS(SELECT 1 FROM ro_payment_receipts WHERE order_id=o.id)
    OR EXISTS(SELECT 1 FROM ro_pin_redemptions r JOIN order_shipments s ON s.order_id=r.order_id AND s.ro_voucher_id=r.voucher_id WHERE r.order_id=o.id)
  ) THEN RAISE EXCEPTION 'Paid product receipt required'; END IF;
 ELSE RAISE EXCEPTION 'PIN purchase is not a product sale'; END IF;
 NEW.recognized_at:=clock_timestamp();
 SELECT * INTO plan FROM commission_plan_releases WHERE package_id=o.package_id AND effective_at<=NEW.recognized_at ORDER BY effective_at DESC,id DESC LIMIT 1;
 NEW.plan_release_id:=CASE WHEN plan.enabled THEN plan.id ELSE NULL END;
 RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION check_commission_run() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE o orders%ROWTYPE; active_plan commission_plan_releases%ROWTYPE; BEGIN
 SELECT * INTO o FROM orders WHERE id=NEW.order_id FOR SHARE;
 IF o.kind NOT IN ('REGISTRATION','RO') OR NEW.recognized_at<o.created_at OR NEW.recognized_at>clock_timestamp() OR NEW.state='LEGACY' THEN RAISE EXCEPTION 'Recognized product sale required'; END IF;
 IF NOT EXISTS(SELECT 1 FROM product_sale_events WHERE order_id=NEW.order_id AND recognized_at=NEW.recognized_at AND plan_release_id IS NOT DISTINCT FROM NEW.plan_release_id) THEN RAISE EXCEPTION 'Immutable product event mismatch'; END IF;
 IF o.kind='REGISTRATION' THEN
  IF NOT EXISTS(SELECT 1 FROM registration_product_receipt(o.id)) THEN RAISE EXCEPTION 'Verified redeemed product sale required'; END IF;
 ELSE
  IF o.status<>'paid' OR NOT (
    EXISTS(SELECT 1 FROM ro_payment_receipts WHERE order_id=o.id AND verified_at<=NEW.recognized_at)
    OR EXISTS(SELECT 1 FROM ro_pin_redemptions r JOIN order_shipments s ON s.order_id=r.order_id AND s.ro_voucher_id=r.voucher_id WHERE r.order_id=o.id AND r.redeemed_at<=NEW.recognized_at)
  ) THEN RAISE EXCEPTION 'Verified RO payment required'; END IF;
 END IF;
 SELECT * INTO active_plan FROM commission_plan_releases WHERE package_id=o.package_id AND effective_at<=NEW.recognized_at ORDER BY effective_at DESC,id DESC LIMIT 1;
 IF NEW.state='NO_ACTIVE_PLAN' THEN
  IF active_plan.enabled THEN RAISE EXCEPTION 'Active approved plan cannot be skipped'; END IF;
 ELSE
  IF active_plan.id IS NULL OR NOT active_plan.enabled OR NEW.plan_release_id IS DISTINCT FROM active_plan.id
   OR NEW.registration_config_id IS DISTINCT FROM active_plan.registration_config_id OR NEW.ro_config_id IS DISTINCT FROM active_plan.ro_config_id
   OR NOT EXISTS(SELECT 1 FROM order_items WHERE id=NEW.order_item_id AND order_id=o.id AND sku_ref=active_plan.sku_ref AND product_type_snapshot=active_plan.product_type) THEN RAISE EXCEPTION 'Active approved plan/product mismatch'; END IF;
 END IF; RETURN NEW;
END $$;

COMMIT;
