BEGIN;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM commission_plan_releases) OR EXISTS(SELECT 1 FROM ro_payment_receipts) OR EXISTS(SELECT 1 FROM product_sale_events) OR EXISTS(SELECT 1 FROM commission_runs WHERE state<>'LEGACY') THEN RAISE EXCEPTION 'Rollback refused: product sale/plan history exists'; END IF;
END $$;
CREATE OR REPLACE FUNCTION check_commission_run() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE k text; p bigint; t timestamptz; BEGIN
 SELECT kind,package_id,created_at INTO k,p,t FROM orders WHERE id=NEW.order_id FOR SHARE;
 IF NOT EXISTS(SELECT 1 FROM order_items WHERE id=NEW.order_item_id AND order_id=NEW.order_id) THEN RAISE EXCEPTION 'Commission product line mismatch'; END IF;
 IF k NOT IN ('REGISTRATION','RO') OR NEW.recognized_at<t OR NEW.recognized_at>clock_timestamp() THEN RAISE EXCEPTION 'Commission requires recognized product sale'; END IF;
 IF k='REGISTRATION' THEN
  IF NEW.ro_config_id IS NOT NULL OR NOT EXISTS(SELECT 1 FROM registration_commission_configs WHERE id=NEW.registration_config_id AND package_id=p AND created_at<=t) THEN RAISE EXCEPTION 'Registration configuration mismatch'; END IF;
 ELSE
  IF NEW.registration_config_id IS NOT NULL OR NOT EXISTS(SELECT 1 FROM ro_commission_configs WHERE id=NEW.ro_config_id AND package_id=p AND created_at<=t) THEN RAISE EXCEPTION 'RO configuration mismatch'; END IF;
 END IF;
 RETURN NEW;
END $$;

DROP TRIGGER recognized_product_invoice ON order_items;
DROP FUNCTION protect_recognized_order_items();
ALTER TABLE commission_runs DROP CONSTRAINT commission_run_event_fk;
DROP TABLE product_sale_events;
DROP FUNCTION check_product_sale_event();
DROP FUNCTION registration_product_receipt(bigint);
ALTER TABLE commission_runs DROP CONSTRAINT commission_runs_config_state_check;
ALTER TABLE commission_runs DROP COLUMN plan_release_id;
ALTER TABLE commission_runs DROP COLUMN state;
ALTER TABLE commission_runs ALTER COLUMN order_item_id SET NOT NULL;
ALTER TABLE commission_runs ADD CONSTRAINT commission_runs_check CHECK(num_nonnulls(registration_config_id,ro_config_id)=1);
DROP TRIGGER product_receipt_unique ON payments;
DROP TRIGGER product_event_unique ON payment_events;
DROP FUNCTION reject_cross_product_receipt();
DROP TABLE ro_payment_receipts;
DROP FUNCTION check_ro_payment_receipt();
DROP TABLE commission_plan_releases;
DROP FUNCTION check_commission_plan_release();
COMMIT;
