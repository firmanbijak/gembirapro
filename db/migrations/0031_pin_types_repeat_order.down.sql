BEGIN;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM pin_types) OR EXISTS(SELECT 1 FROM package_specs)
   OR EXISTS(SELECT 1 FROM ro_pin_package_links) OR EXISTS(SELECT 1 FROM ro_pin_redemptions)
   OR EXISTS(SELECT 1 FROM pin_configuration_audit)
   OR EXISTS(SELECT 1 FROM registration_package_groups WHERE purchase_group_id IS NULL)
   OR EXISTS(SELECT 1 FROM voucher_purchase_groups WHERE pin_type_version IS NOT NULL)
 THEN RAISE EXCEPTION 'Rollback refused: PIN configuration or RO history exists'; END IF;
END $$;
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
$$;
CREATE OR REPLACE FUNCTION check_product_sale_event() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE o orders%ROWTYPE; plan commission_plan_releases%ROWTYPE; BEGIN
 SELECT * INTO o FROM orders WHERE id=NEW.order_id FOR UPDATE;
 PERFORM id FROM packages WHERE id=o.package_id FOR SHARE;
 IF o.kind='REGISTRATION' THEN
  IF o.status<>'created' OR NOT EXISTS(SELECT 1 FROM registration_product_receipt(o.id)) THEN RAISE EXCEPTION 'Completed paid registration required'; END IF;
 ELSIF o.kind='RO' THEN
  IF o.status<>'paid' OR NOT EXISTS(SELECT 1 FROM ro_payment_receipts WHERE order_id=o.id) THEN RAISE EXCEPTION 'Paid product receipt required'; END IF;
 ELSE RAISE EXCEPTION 'VC purchase is not a product sale'; END IF;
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
  IF o.status<>'paid' OR NOT EXISTS(SELECT 1 FROM ro_payment_receipts WHERE order_id=o.id AND verified_at<=NEW.recognized_at) THEN RAISE EXCEPTION 'Verified RO payment required'; END IF;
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
CREATE OR REPLACE FUNCTION check_voucher_redemption() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    confirmed_at timestamptz;
    blocked_time timestamptz;
BEGIN
    SELECT payment_confirmed_at, blocked_at
      INTO confirmed_at, blocked_time
      FROM vouchers
     WHERE id = NEW.voucher_id
     FOR UPDATE;

    IF NOT FOUND OR confirmed_at IS NULL OR blocked_time IS NOT NULL THEN
        RAISE EXCEPTION 'Voucher is not confirmed and available';
    END IF;
    RETURN NEW;
END;
$$;
DROP TRIGGER voucher_ownerships_ro_guard ON voucher_ownerships;
DROP FUNCTION reject_ro_pin_transfer();
DROP TRIGGER ro_pin_shipment_complete ON ro_pin_redemptions;
DROP FUNCTION require_ro_pin_shipment();
DROP TRIGGER order_shipments_ro_guard ON order_shipments;
DROP FUNCTION guard_ro_shipment();
ALTER TABLE order_shipments DROP CONSTRAINT order_shipments_pin_use;
ALTER TABLE order_shipments DROP COLUMN ro_voucher_id;
ALTER TABLE order_shipments DROP COLUMN package_name_snapshot;
ALTER TABLE order_shipments ALTER COLUMN voucher_id SET NOT NULL;
DROP TABLE ro_pin_requests;
DROP TABLE ro_pin_redemptions;
DROP FUNCTION guard_ro_pin_redemption();
DROP TABLE pin_configuration_audit;
DROP TABLE ro_pin_package_links;
DROP TABLE package_specs;
ALTER TABLE voucher_purchase_groups DROP CONSTRAINT voucher_purchase_group_type_pair,
 DROP CONSTRAINT voucher_purchase_group_type_fk,
 DROP COLUMN pin_type_version, DROP COLUMN pin_value_idr;
DROP TABLE pin_types;
ALTER TABLE registration_package_groups ALTER COLUMN purchase_group_id SET NOT NULL;
DROP FUNCTION pin_config_immutable();
DROP FUNCTION pin_config_superadmin();
COMMIT;
