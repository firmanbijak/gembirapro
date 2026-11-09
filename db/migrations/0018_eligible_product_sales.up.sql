BEGIN;
-- Publication records an already approved document; no plan or rates are seeded.
CREATE TABLE commission_plan_releases (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 package_id bigint NOT NULL REFERENCES packages(id) ON DELETE RESTRICT,
 version integer NOT NULL CHECK(version>0),
 registration_config_id bigint REFERENCES registration_commission_configs(id) ON DELETE RESTRICT,
 ro_config_id bigint REFERENCES ro_commission_configs(id) ON DELETE RESTRICT,
 rule_version text NOT NULL CHECK(rule_version='PRD-v0.4-Q5'),
 sku_ref text NOT NULL CHECK(btrim(sku_ref)<>'' AND octet_length(sku_ref)<=200),
 product_type text NOT NULL CHECK(product_type IN ('PHYSICAL','DIGITAL')),
 document_ref text NOT NULL CHECK(btrim(document_ref)<>'' AND octet_length(document_ref)<=1000),
 document_sha256 bytea NOT NULL CHECK(octet_length(document_sha256)=32),
 business_approval_ref text NOT NULL CHECK(btrim(business_approval_ref)<>''),
 finance_approval_ref text NOT NULL CHECK(btrim(finance_approval_ref)<>''),
 sku_approval_ref text NOT NULL CHECK(btrim(sku_approval_ref)<>''),
 enabled boolean NOT NULL,
 recorded_by bigint NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
 reason text NOT NULL CHECK(btrim(reason)<>'' AND octet_length(reason)<=1000),
 effective_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(package_id,version), CHECK(num_nonnulls(registration_config_id,ro_config_id)=1)
);
CREATE INDEX commission_plan_effective_idx ON commission_plan_releases(package_id,effective_at DESC,id DESC);
CREATE FUNCTION check_commission_plan_release() RETURNS trigger LANGUAGE plpgsql AS $$ DECLARE k text; BEGIN
 PERFORM id FROM packages WHERE id=NEW.package_id FOR UPDATE;
 SELECT kind INTO k FROM packages WHERE id=NEW.package_id;
 PERFORM 1 FROM verification_superadmins s JOIN members m ON m.id=s.member_id
 WHERE s.member_id=NEW.recorded_by AND s.enabled AND m.status='Aktif' FOR SHARE OF s,m;
 IF NOT FOUND THEN RAISE EXCEPTION 'Plan recording requires active Superadmin'; END IF;
 IF NEW.version<>(SELECT coalesce(max(version),0)+1 FROM commission_plan_releases WHERE package_id=NEW.package_id) THEN RAISE EXCEPTION 'Plan version conflict'; END IF;
 IF k='REGISTRATION' THEN
  IF NEW.ro_config_id IS NOT NULL OR NOT EXISTS(SELECT 1 FROM registration_commission_configs c JOIN commission_config_audit a ON a.registration_config_id=c.id
   WHERE c.id=NEW.registration_config_id AND c.package_id=NEW.package_id AND c.hs_first5_idr IS NOT NULL AND c.hs_6plus_idr IS NOT NULL AND c.hsu_idr IS NOT NULL
   AND c.hg_gen_1_idr IS NOT NULL AND c.hg_gen_2_idr IS NOT NULL AND c.hg_gen_3_idr IS NOT NULL AND c.hg_gen_4_idr IS NOT NULL AND c.hg_gen_5_idr IS NOT NULL
   AND c.hg_gen_6_idr IS NOT NULL AND c.hg_gen_7_idr IS NOT NULL AND c.hg_gen_8_idr IS NOT NULL AND c.hg_gen_9_idr IS NOT NULL AND c.hg_gen_10_idr IS NOT NULL) THEN RAISE EXCEPTION 'Approved registration config required'; END IF;
 ELSE
  IF NEW.registration_config_id IS NOT NULL OR NOT EXISTS(SELECT 1 FROM ro_commission_configs c JOIN commission_config_audit a ON a.ro_config_id=c.id
   WHERE c.id=NEW.ro_config_id AND c.package_id=NEW.package_id) THEN RAISE EXCEPTION 'Approved RO config required'; END IF;
 END IF;
 NEW.effective_at:=clock_timestamp(); RETURN NEW;
END $$;
CREATE TRIGGER commission_plan_publication BEFORE INSERT ON commission_plan_releases FOR EACH ROW EXECUTE FUNCTION check_commission_plan_release();
CREATE TRIGGER commission_plan_history BEFORE UPDATE OR DELETE ON commission_plan_releases FOR EACH ROW EXECUTE FUNCTION reject_p02c_history_change();
-- Existing payments are tied by FK to VC purchase details. RO needs its own receipt.
CREATE TABLE ro_payment_receipts (
 order_id bigint PRIMARY KEY REFERENCES orders(id) ON DELETE RESTRICT,
 provider text NOT NULL CHECK(btrim(provider)<>'' AND octet_length(provider)<=100),
 transaction_ref text NOT NULL CHECK(btrim(transaction_ref)<>'' AND octet_length(transaction_ref)<=200),
 event_ref text NOT NULL CHECK(btrim(event_ref)<>'' AND octet_length(event_ref)<=200),
 amount_idr bigint NOT NULL CHECK(amount_idr>0), currency text NOT NULL CHECK(currency='IDR'),
 verified_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(provider,transaction_ref), UNIQUE(provider,event_ref)
);
CREATE FUNCTION check_ro_payment_receipt() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 -- Same advisory keys/order as the existing VC payment verifier.
 PERFORM pg_advisory_xact_lock(hashtextextended(format('vc-event:[%s,%s]',to_json(NEW.provider),to_json(NEW.event_ref)),0));
 PERFORM pg_advisory_xact_lock(hashtextextended(format('vc-txn:[%s,%s]',to_json(NEW.provider),to_json(NEW.transaction_ref)),0));
 IF EXISTS(SELECT 1 FROM payments WHERE provider=NEW.provider AND transaction_ref=NEW.transaction_ref)
   OR EXISTS(SELECT 1 FROM payment_events WHERE provider=NEW.provider AND event_ref=NEW.event_ref) THEN RAISE EXCEPTION 'Company receipt already used for VC'; END IF;
 IF NOT EXISTS(SELECT 1 FROM orders WHERE id=NEW.order_id AND kind='RO' AND status IN ('created','payment_pending','paid'))
   OR NEW.amount_idr<>(SELECT coalesce(sum(line_total_idr),0) FROM order_items WHERE order_id=NEW.order_id)
   OR NOT EXISTS(SELECT 1 FROM order_items WHERE order_id=NEW.order_id)
   OR EXISTS(SELECT 1 FROM order_items WHERE order_id=NEW.order_id AND (product_type_snapshot IS NULL OR product_type_snapshot NOT IN ('PHYSICAL','DIGITAL'))) THEN RAISE EXCEPTION 'RO product receipt mismatch'; END IF;
 NEW.verified_at:=clock_timestamp(); RETURN NEW;
END $$;
CREATE TRIGGER ro_payment_source BEFORE INSERT ON ro_payment_receipts FOR EACH ROW EXECUTE FUNCTION check_ro_payment_receipt();
CREATE TRIGGER ro_payment_history BEFORE UPDATE OR DELETE ON ro_payment_receipts FOR EACH ROW EXECUTE FUNCTION reject_p02c_history_change();
CREATE FUNCTION reject_cross_product_receipt() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF TG_TABLE_NAME='payments' THEN
  PERFORM pg_advisory_xact_lock(hashtextextended(format('vc-txn:[%s,%s]',to_json(NEW.provider),to_json(NEW.transaction_ref)),0));
  IF EXISTS(SELECT 1 FROM ro_payment_receipts WHERE provider=NEW.provider AND transaction_ref=NEW.transaction_ref) THEN RAISE EXCEPTION 'Receipt already used for RO'; END IF;
 ELSE
  PERFORM pg_advisory_xact_lock(hashtextextended(format('vc-event:[%s,%s]',to_json(NEW.provider),to_json(NEW.event_ref)),0));
  IF EXISTS(SELECT 1 FROM ro_payment_receipts WHERE provider=NEW.provider AND event_ref=NEW.event_ref) THEN RAISE EXCEPTION 'Event already used for RO'; END IF;
 END IF; RETURN NEW;
END $$;
CREATE TRIGGER product_receipt_unique BEFORE INSERT ON payments FOR EACH ROW EXECUTE FUNCTION reject_cross_product_receipt();
CREATE TRIGGER product_event_unique BEFORE INSERT ON payment_events FOR EACH ROW EXECUTE FUNCTION reject_cross_product_receipt();
ALTER TABLE commission_runs ADD COLUMN state text NOT NULL DEFAULT 'LEGACY' CHECK(state IN ('LEGACY','ALLOCATED','NO_ACTIVE_PLAN'));
ALTER TABLE commission_runs ADD COLUMN plan_release_id bigint REFERENCES commission_plan_releases(id) ON DELETE RESTRICT;
ALTER TABLE commission_runs ALTER COLUMN order_item_id DROP NOT NULL;
ALTER TABLE commission_runs DROP CONSTRAINT commission_runs_check;
ALTER TABLE commission_runs ADD CONSTRAINT commission_runs_config_state_check CHECK(
 (state='NO_ACTIVE_PLAN' AND num_nonnulls(registration_config_id,ro_config_id,plan_release_id)=0 AND order_item_id IS NULL AND jsonb_array_length(allocation_snapshot)=0)
 OR (state IN ('LEGACY','ALLOCATED') AND num_nonnulls(registration_config_id,ro_config_id)=1 AND order_item_id IS NOT NULL AND (state='LEGACY' OR plan_release_id IS NOT NULL))
);
CREATE FUNCTION registration_product_receipt(target_order bigint) RETURNS TABLE(payment_id bigint) LANGUAGE sql STABLE AS $$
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
-- One immutable source event pins sale time/plan before calculation, in the same transaction.
CREATE TABLE product_sale_events (
 order_id bigint PRIMARY KEY REFERENCES orders(id) ON DELETE RESTRICT,
 plan_release_id bigint REFERENCES commission_plan_releases(id) ON DELETE RESTRICT,
 recognized_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE FUNCTION check_product_sale_event() RETURNS trigger LANGUAGE plpgsql AS $$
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
CREATE TRIGGER product_sale_source BEFORE INSERT ON product_sale_events FOR EACH ROW EXECUTE FUNCTION check_product_sale_event();
CREATE TRIGGER product_sale_history BEFORE UPDATE OR DELETE ON product_sale_events FOR EACH ROW EXECUTE FUNCTION reject_p02c_history_change();
ALTER TABLE commission_runs ADD CONSTRAINT commission_run_event_fk FOREIGN KEY(order_id) REFERENCES product_sale_events(order_id) NOT VALID;
CREATE FUNCTION protect_recognized_order_items() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target bigint; BEGIN
 target:=CASE WHEN TG_OP='DELETE' THEN OLD.order_id ELSE NEW.order_id END;
 IF EXISTS(SELECT 1 FROM commission_runs WHERE order_id=target) OR EXISTS(SELECT 1 FROM ro_payment_receipts WHERE order_id=target)
  OR (TG_OP='UPDATE' AND (EXISTS(SELECT 1 FROM commission_runs WHERE order_id=OLD.order_id) OR EXISTS(SELECT 1 FROM ro_payment_receipts WHERE order_id=OLD.order_id))) THEN
  RAISE EXCEPTION 'Recognized product invoice is immutable'; END IF;
 RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER recognized_product_invoice BEFORE INSERT OR UPDATE OR DELETE ON order_items FOR EACH ROW EXECUTE FUNCTION protect_recognized_order_items();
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
COMMIT;
