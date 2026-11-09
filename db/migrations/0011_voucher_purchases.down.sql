BEGIN;
DO $$BEGIN
    IF EXISTS(SELECT 1 FROM voucher_purchase_groups) OR EXISTS(SELECT 1 FROM orders WHERE kind='VOUCHER_PURCHASE')
       OR EXISTS(SELECT 1 FROM payments) OR EXISTS(SELECT 1 FROM payment_events)
       OR EXISTS(SELECT 1 FROM voucher_purchase_details) OR EXISTS(SELECT 1 FROM voucher_purchase_issuances) THEN
        RAISE EXCEPTION 'Voucher purchase rollback refused: configuration or transaction history exists';
    END IF;
END$$;
DROP TRIGGER voucher_purchase_complete ON orders;
DROP TRIGGER voucher_purchase_complete ON order_items;
DROP TRIGGER orders_voucher_purchase_guard ON orders;
DROP TRIGGER order_items_voucher_purchase_guard ON order_items;
DROP TABLE voucher_purchase_issuances;
DROP TABLE payment_events;
DROP TABLE payments;
DROP TABLE voucher_purchase_details;
DROP TABLE voucher_purchase_groups;
DROP FUNCTION check_voucher_purchase_complete();
DROP FUNCTION guard_voucher_purchase_item();
DROP FUNCTION guard_voucher_purchase_order();
DROP FUNCTION stamp_voucher_purchase();
DROP FUNCTION protect_voucher_purchase_history();
ALTER TABLE orders DROP CONSTRAINT orders_package_presence;
ALTER TABLE orders DROP CONSTRAINT orders_kind_check;
ALTER TABLE orders ALTER COLUMN package_id SET NOT NULL;
ALTER TABLE orders ADD CONSTRAINT orders_kind_check CHECK (kind IN ('REGISTRATION','RO'));
COMMIT;
