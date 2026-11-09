BEGIN;

LOCK TABLE orders, registrations, voucher_redemptions, order_shipments,
    shipment_status_history IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM order_shipments) OR EXISTS (SELECT 1 FROM shipment_status_history) THEN
        RAISE EXCEPTION 'P03-F1 rollback refused: shipping records or history contain data';
    END IF;
END;
$$;

DROP TRIGGER voucher_redemptions_require_shipment ON voucher_redemptions;
DROP FUNCTION require_redemption_shipment();
DROP FUNCTION ensure_registration_shipment(bigint, bigint, text, text, text, text);
DROP TABLE shipment_status_history;
DROP TABLE order_shipments;
DROP FUNCTION record_shipment_status();
DROP FUNCTION protect_shipment_status_history();
DROP FUNCTION guard_order_shipment();
ALTER TABLE registrations DROP CONSTRAINT registrations_shipping_reference_unique;
ALTER TABLE orders DROP CONSTRAINT orders_shipping_reference_unique;

COMMIT;
