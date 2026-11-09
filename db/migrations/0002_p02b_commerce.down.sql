BEGIN;

-- Never discard business rows during rollback.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM voucher_redemptions)
       OR EXISTS (SELECT 1 FROM registrations)
       OR EXISTS (SELECT 1 FROM order_items)
       OR EXISTS (SELECT 1 FROM orders)
       OR EXISTS (SELECT 1 FROM vouchers) THEN
        RAISE EXCEPTION 'P02-B rollback refused: tables contain data';
    END IF;
END;
$$;

DROP TABLE voucher_redemptions;
DROP FUNCTION reject_voucher_redemption_change();
DROP FUNCTION check_voucher_redemption();
DROP TABLE registrations;
DROP TABLE order_items;
DROP TABLE orders;
DROP TABLE vouchers;
ALTER TABLE packages DROP CONSTRAINT packages_id_kind_unique;

COMMIT;
