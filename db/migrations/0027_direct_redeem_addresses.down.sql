BEGIN;
-- A populated release must be restored from a validated backup; never erase
-- address snapshots or redemption audit to downgrade a live database.
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM member_addresses) OR EXISTS(SELECT 1 FROM order_shipments WHERE recipient_address_details IS NOT NULL)
  OR EXISTS(SELECT 1 FROM voucher_redemptions WHERE redeem_authority IS NOT NULL)
 THEN RAISE EXCEPTION 'Rollback refused: address or direct redemption history exists'; END IF;
END;$$;
DROP TRIGGER voucher_redemptions_require_address ON voucher_redemptions;
DROP FUNCTION require_direct_redemption_address();
DROP TRIGGER voucher_redemptions_direct_audit ON voucher_redemptions;
DROP FUNCTION check_direct_redemption_audit();
ALTER TABLE voucher_redemptions DROP COLUMN redeem_authority,DROP COLUMN requested_by_member_id,DROP COLUMN sponsor_member_id;
DROP FUNCTION ensure_registration_shipment(bigint,bigint,text,text,text,text,jsonb);
DROP TRIGGER order_shipments_address_validation ON order_shipments;
ALTER TABLE order_shipments DROP COLUMN recipient_address_details;
DROP TABLE member_addresses;
DROP FUNCTION check_indonesia_address();
DROP FUNCTION valid_indonesia_address(jsonb);
DROP TABLE indonesia_address_regions;
COMMIT;
