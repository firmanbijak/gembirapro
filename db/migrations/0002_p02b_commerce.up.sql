BEGIN;

-- P02-A owns packages; this key lets orders enforce matching package kinds.
ALTER TABLE packages ADD CONSTRAINT packages_id_kind_unique UNIQUE (id, kind);

CREATE TABLE vouchers (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    code_hash bytea NOT NULL UNIQUE CHECK (octet_length(code_hash) > 0),
    payment_confirmed_at timestamptz,
    blocked_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE orders (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    member_id bigint NOT NULL REFERENCES members (id) ON DELETE RESTRICT,
    package_id bigint NOT NULL,
    kind text NOT NULL CHECK (kind IN ('REGISTRATION', 'RO')),
    status text NOT NULL CHECK (btrim(status) <> ''),
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT orders_package_kind_fk FOREIGN KEY (package_id, kind)
        REFERENCES packages (id, kind) ON UPDATE RESTRICT ON DELETE RESTRICT,
    CONSTRAINT orders_id_member_kind_unique UNIQUE (id, member_id, kind)
);

CREATE INDEX orders_member_id_id_idx ON orders (member_id, id DESC);
CREATE INDEX orders_package_kind_idx ON orders (package_id, kind);

CREATE TABLE order_items (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    order_id bigint NOT NULL REFERENCES orders (id) ON DELETE RESTRICT,
    sku_ref text NOT NULL CHECK (btrim(sku_ref) <> ''),
    quantity integer NOT NULL CHECK (quantity > 0),
    line_total_idr bigint NOT NULL CHECK (line_total_idr >= 0),
    product_type_snapshot text,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX order_items_order_id_id_idx ON order_items (order_id, id);

CREATE TABLE registrations (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    member_id bigint NOT NULL UNIQUE REFERENCES members (id) ON DELETE RESTRICT,
    order_id bigint NOT NULL UNIQUE,
    order_kind text NOT NULL DEFAULT 'REGISTRATION'
        CHECK (order_kind = 'REGISTRATION'),
    voucher_id bigint NOT NULL UNIQUE REFERENCES vouchers (id) ON DELETE RESTRICT,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT registrations_order_member_kind_fk
        FOREIGN KEY (order_id, member_id, order_kind)
        REFERENCES orders (id, member_id, kind) ON UPDATE RESTRICT ON DELETE RESTRICT,
    CONSTRAINT registrations_id_voucher_member_unique
        UNIQUE (id, voucher_id, member_id)
);

CREATE TABLE voucher_redemptions (
    voucher_id bigint PRIMARY KEY REFERENCES vouchers (id) ON DELETE RESTRICT,
    registration_id bigint NOT NULL UNIQUE,
    redeemed_by_member_id bigint NOT NULL,
    redeemed_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT voucher_redemptions_registration_match_fk
        FOREIGN KEY (registration_id, voucher_id, redeemed_by_member_id)
        REFERENCES registrations (id, voucher_id, member_id)
        ON UPDATE RESTRICT ON DELETE RESTRICT
);

-- At most one redemption is guaranteed by voucher_id PK, including concurrent inserts.
-- Payment proof is recorded here, but its verification workflow is outside P02-B.
CREATE FUNCTION check_voucher_redemption() RETURNS trigger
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

CREATE TRIGGER voucher_redemptions_insert_guard
BEFORE INSERT ON voucher_redemptions
FOR EACH ROW EXECUTE FUNCTION check_voucher_redemption();

CREATE FUNCTION reject_voucher_redemption_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Voucher redemption is immutable';
END;
$$;

CREATE TRIGGER voucher_redemptions_immutable_guard
BEFORE UPDATE OR DELETE ON voucher_redemptions
FOR EACH ROW EXECUTE FUNCTION reject_voucher_redemption_change();

COMMIT;
