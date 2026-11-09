BEGIN;

-- Reuse the existing sales order; the new row is its shipping detail, not a
-- second sale. Composite FKs keep the chosen member/package and redeem aligned.
ALTER TABLE orders ADD CONSTRAINT orders_shipping_reference_unique
    UNIQUE (id, member_id, package_id);
ALTER TABLE registrations ADD CONSTRAINT registrations_shipping_reference_unique
    UNIQUE (order_id, voucher_id);

CREATE TABLE order_shipments (
    order_id bigint PRIMARY KEY,
    voucher_id bigint NOT NULL UNIQUE REFERENCES voucher_redemptions (voucher_id) ON DELETE RESTRICT,
    recipient_member_id bigint NOT NULL,
    package_id bigint NOT NULL,
    recipient_name text NOT NULL CHECK (recipient_name ~ '[^[:space:]]'),
    recipient_phone text NOT NULL CHECK (recipient_phone ~ '[^[:space:]]'),
    -- Full address as recorded during registration; no invented regional fields.
    recipient_address_snapshot text NOT NULL CHECK (recipient_address_snapshot ~ '[^[:space:]]'),
    status text NOT NULL DEFAULT 'Menunggu Proses'
        CHECK (status IN ('Menunggu Proses', 'Diproses', 'Dikirim', 'Selesai')),
    courier text CHECK (courier IS NULL OR courier ~ '[^[:space:]]'),
    tracking_number text CHECK (tracking_number IS NULL OR tracking_number ~ '[^[:space:]]'),
    changed_by_ref text NOT NULL CHECK (changed_by_ref ~ '[^[:space:]]'),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT order_shipments_order_fk FOREIGN KEY (order_id, recipient_member_id, package_id)
        REFERENCES orders (id, member_id, package_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
    CONSTRAINT order_shipments_registration_fk FOREIGN KEY (order_id, voucher_id)
        REFERENCES registrations (order_id, voucher_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
    CHECK (status NOT IN ('Dikirim', 'Selesai') OR (courier IS NOT NULL AND tracking_number IS NOT NULL))
);
CREATE INDEX order_shipments_queue_idx ON order_shipments (status, order_id);
CREATE INDEX order_shipments_member_idx ON order_shipments (recipient_member_id, order_id DESC);
CREATE INDEX order_shipments_package_idx ON order_shipments (package_id);

CREATE TABLE shipment_status_history (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    order_id bigint NOT NULL REFERENCES order_shipments (order_id) ON DELETE RESTRICT,
    from_status text CHECK (from_status IN ('Menunggu Proses', 'Diproses', 'Dikirim', 'Selesai')),
    to_status text NOT NULL CHECK (to_status IN ('Menunggu Proses', 'Diproses', 'Dikirim', 'Selesai')),
    changed_by_ref text NOT NULL CHECK (changed_by_ref ~ '[^[:space:]]'),
    changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE (order_id, to_status),
    CHECK (from_status IS DISTINCT FROM to_status)
);

CREATE FUNCTION guard_order_shipment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'Shipping record cannot be deleted';
    ELSIF TG_OP = 'INSERT' THEN
        IF NEW.status <> 'Menunggu Proses' THEN
            RAISE EXCEPTION 'Shipping must start at Menunggu Proses';
        END IF;
        NEW.created_at := clock_timestamp();
    ELSE
        IF ROW(NEW.order_id, NEW.voucher_id, NEW.recipient_member_id, NEW.package_id,
               NEW.recipient_name, NEW.recipient_phone, NEW.recipient_address_snapshot, NEW.created_at)
           IS DISTINCT FROM
           ROW(OLD.order_id, OLD.voucher_id, OLD.recipient_member_id, OLD.package_id,
               OLD.recipient_name, OLD.recipient_phone, OLD.recipient_address_snapshot, OLD.created_at) THEN
            RAISE EXCEPTION 'Shipping registration snapshot cannot be changed';
        END IF;
        IF NEW.status <> OLD.status AND NOT (
            (OLD.status = 'Menunggu Proses' AND NEW.status = 'Diproses') OR
            (OLD.status = 'Diproses' AND NEW.status = 'Dikirim') OR
            (OLD.status = 'Dikirim' AND NEW.status = 'Selesai')) THEN
            RAISE EXCEPTION 'Invalid shipping status transition';
        END IF;
    END IF;
    NEW.updated_at := clock_timestamp();
    RETURN NEW;
END;
$$;
CREATE TRIGGER order_shipments_guard BEFORE INSERT OR UPDATE OR DELETE ON order_shipments
FOR EACH ROW EXECUTE FUNCTION guard_order_shipment();

CREATE FUNCTION protect_shipment_status_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP <> 'INSERT' OR pg_trigger_depth() < 2 THEN
        RAISE EXCEPTION 'Shipping status history is generated and immutable';
    END IF;
    NEW.changed_at := clock_timestamp();
    RETURN NEW;
END;
$$;
CREATE TRIGGER shipment_status_history_guard BEFORE INSERT OR UPDATE OR DELETE ON shipment_status_history
FOR EACH ROW EXECUTE FUNCTION protect_shipment_status_history();

CREATE FUNCTION record_shipment_status() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        INSERT INTO shipment_status_history (order_id, to_status, changed_by_ref)
        VALUES (NEW.order_id, NEW.status, NEW.changed_by_ref);
    ELSIF OLD.status IS DISTINCT FROM NEW.status THEN
        INSERT INTO shipment_status_history (order_id, from_status, to_status, changed_by_ref)
        VALUES (NEW.order_id, OLD.status, NEW.status, NEW.changed_by_ref);
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER order_shipments_status_audit AFTER INSERT OR UPDATE ON order_shipments
FOR EACH ROW EXECUTE FUNCTION record_shipment_status();

-- New redemptions cannot commit without a shipping detail. Legacy rows are
-- neither fabricated/backfilled nor retroactively rejected. The registration
-- core must explicitly supply recipient snapshots in the same transaction.
CREATE FUNCTION require_redemption_shipment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM order_shipments WHERE voucher_id = NEW.voucher_id) THEN
        RAISE EXCEPTION 'Redemption requires one shipping order in the same transaction';
    END IF;
    RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER voucher_redemptions_require_shipment
AFTER INSERT ON voucher_redemptions DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION require_redemption_shipment();

-- Natural-key idempotency: one existing order/redeem is one shipping detail.
-- Identical retries return it; conflicting recipient snapshots are rejected.
CREATE FUNCTION ensure_registration_shipment(
    p_order_id bigint, p_voucher_id bigint, p_name text, p_phone text,
    p_address text, p_actor_ref text
) RETURNS TABLE (order_id bigint, replayed boolean) LANGUAGE plpgsql AS $$
DECLARE
    source_order orders%ROWTYPE;
    existing order_shipments%ROWTYPE;
BEGIN
    IF p_actor_ref IS NULL OR p_actor_ref !~ '[^[:space:]]' THEN
        RAISE EXCEPTION 'Shipping actor reference required';
    END IF;
    SELECT * INTO source_order FROM orders AS o WHERE o.id = p_order_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Registration order unavailable'; END IF;
    SELECT * INTO existing FROM order_shipments AS s WHERE s.order_id = p_order_id;
    IF FOUND THEN
        IF ROW(existing.voucher_id, existing.recipient_name, existing.recipient_phone, existing.recipient_address_snapshot)
           IS DISTINCT FROM ROW(p_voucher_id, p_name, p_phone, p_address) THEN
            RAISE EXCEPTION 'Shipping idempotency conflict';
        END IF;
        RETURN QUERY SELECT existing.order_id, true;
        RETURN;
    END IF;
    INSERT INTO order_shipments (order_id, voucher_id, recipient_member_id, package_id,
        recipient_name, recipient_phone, recipient_address_snapshot, changed_by_ref)
    VALUES (p_order_id, p_voucher_id, source_order.member_id, source_order.package_id,
        p_name, p_phone, p_address, p_actor_ref);
    RETURN QUERY SELECT p_order_id, false;
END;
$$;
REVOKE ALL ON FUNCTION ensure_registration_shipment(bigint, bigint, text, text, text, text) FROM PUBLIC;

COMMIT;
