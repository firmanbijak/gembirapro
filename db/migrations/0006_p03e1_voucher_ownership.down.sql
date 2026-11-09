BEGIN;

-- Hold writes while deciding whether removing the additive schema is safe.
LOCK TABLE vouchers, voucher_redemptions, voucher_ownerships,
    voucher_transfer_batches, voucher_ownership_history IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM voucher_ownerships)
       OR EXISTS (SELECT 1 FROM voucher_transfer_batches)
       OR EXISTS (SELECT 1 FROM voucher_ownership_history)
       OR EXISTS (SELECT 1 FROM voucher_redemptions WHERE owner_member_id IS NOT NULL) THEN
        RAISE EXCEPTION 'P03-E1 rollback refused: ownership or transfer evidence contains data';
    END IF;
END;
$$;

DROP TRIGGER voucher_redemptions_ownership_guard ON voucher_redemptions;
DROP FUNCTION guard_voucher_redemption_owner();
ALTER TABLE voucher_redemptions DROP COLUMN owner_member_id;
ALTER TABLE vouchers DROP COLUMN ownership_revision;
DROP FUNCTION transfer_owned_vouchers(bigint, bigint, bigint[], bytea);
DROP TABLE voucher_ownerships;
DROP TABLE voucher_ownership_history;
DROP TABLE voucher_transfer_batches;
DROP FUNCTION check_voucher_batch_complete();
DROP FUNCTION record_voucher_ownership();
DROP FUNCTION guard_voucher_ownership();
DROP FUNCTION protect_voucher_history();
DROP FUNCTION stamp_voucher_ownership_audit();

COMMIT;
