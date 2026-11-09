BEGIN;
-- Preserve existing status values and all business/history rows. No member seed.
ALTER TABLE superadmin_operations_audit DROP CONSTRAINT superadmin_operations_audit_entity_type_check,
 DROP CONSTRAINT superadmin_operations_audit_action_check;
ALTER TABLE superadmin_operations_audit
 ADD CONSTRAINT superadmin_operations_audit_entity_type_check CHECK(entity_type IN ('PACKAGE','SHIPMENT','MEMBER')),
 ADD CONSTRAINT superadmin_operations_audit_action_check CHECK(action IN ('PACKAGE_CREATED','PACKAGE_UPDATED','SHIPMENT_ADVANCED','MEMBER_STATUS_CHANGED')),
 ADD CONSTRAINT superadmin_member_status_audit_check CHECK(
  (entity_type<>'MEMBER' AND action<>'MEMBER_STATUS_CHANGED') OR
  (entity_type='MEMBER' AND action='MEMBER_STATUS_CHANGED' AND coalesce(
   before_snapshot->>'status' IN ('Aktif','Suspend') AND after_snapshot->>'status' IN ('Aktif','Suspend')
   AND before_snapshot->>'status'<>after_snapshot->>'status',false)));

CREATE FUNCTION require_active_order_member() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM id FROM members WHERE id=NEW.member_id AND status='Aktif' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Active member required for a new order'; END IF;
 RETURN NEW;
END;$$;
CREATE TRIGGER orders_active_member_guard BEFORE INSERT ON orders
 FOR EACH ROW EXECUTE FUNCTION require_active_order_member();

CREATE FUNCTION require_active_redemption_owner() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM id FROM members WHERE id=NEW.owner_member_id AND status='Aktif' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Active voucher owner required for redemption'; END IF;
 RETURN NEW;
END;$$;
CREATE TRIGGER voucher_redemptions_member_status_guard BEFORE INSERT ON voucher_redemptions
 FOR EACH ROW EXECUTE FUNCTION require_active_redemption_owner();

CREATE OR REPLACE FUNCTION transfer_owned_vouchers(
    p_sender bigint, p_recipient bigint, p_voucher_ids bigint[], p_key_hash bytea
) RETURNS TABLE (batch_id bigint, replayed boolean) LANGUAGE plpgsql AS $$
DECLARE
    ids bigint[];
    existing voucher_transfer_batches%ROWTYPE;
    new_batch_id bigint;
    voucher_id_to_move bigint;
BEGIN
    SELECT array_agg(v ORDER BY v) INTO ids FROM unnest(p_voucher_ids) AS v;
    IF p_sender IS NULL OR p_recipient IS NULL OR p_sender = p_recipient
       OR p_key_hash IS NULL OR octet_length(p_key_hash) <> 32
       OR ids IS NULL OR cardinality(ids) = 0
       OR cardinality(ids) <> (SELECT count(DISTINCT v) FROM unnest(ids) AS v)
       OR EXISTS (SELECT 1 FROM unnest(ids) AS v WHERE v IS NULL OR v <= 0) THEN
        RAISE EXCEPTION 'Invalid voucher transfer input';
    END IF;
    -- Membership lock precedes voucher locks, matching registration and grants.
    PERFORM id FROM members WHERE id=p_sender AND status='Aktif' FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Active voucher sender required'; END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended(
        'voucher-transfer:' || p_sender || ':' || encode(p_key_hash, 'hex'), 0));
    SELECT * INTO existing FROM voucher_transfer_batches
      WHERE sender_member_id = p_sender AND key_hash = p_key_hash;
    IF FOUND THEN
        IF existing.recipient_member_id <> p_recipient OR existing.voucher_ids <> ids THEN
            RAISE EXCEPTION 'Voucher transfer idempotency conflict';
        END IF;
        RETURN QUERY SELECT existing.id, true;
        RETURN;
    END IF;
    -- Deterministic row locks shared with redeem and ownership assignment.
    PERFORM id FROM vouchers WHERE id = ANY(ids) ORDER BY id FOR UPDATE;
    IF (SELECT count(*) FROM voucher_ownerships AS o JOIN vouchers AS v ON v.id = o.voucher_id
        WHERE v.id = ANY(ids) AND o.owner_member_id = p_sender
          AND v.payment_confirmed_at IS NOT NULL AND v.blocked_at IS NULL
          AND NOT EXISTS (SELECT 1 FROM voucher_redemptions AS r WHERE r.voucher_id = v.id))
       <> cardinality(ids) THEN
        RAISE EXCEPTION 'Voucher unavailable or not owned by sender';
    END IF;
    INSERT INTO voucher_transfer_batches (sender_member_id, recipient_member_id, key_hash, voucher_ids)
      VALUES (p_sender, p_recipient, p_key_hash, ids) RETURNING id INTO new_batch_id;
    FOREACH voucher_id_to_move IN ARRAY ids LOOP
        UPDATE voucher_ownerships SET owner_member_id = p_recipient, last_transfer_batch_id = new_batch_id
          WHERE voucher_id = voucher_id_to_move;
    END LOOP;
    RETURN QUERY SELECT new_batch_id, false;
END;
$$;
COMMIT;
