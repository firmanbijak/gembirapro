BEGIN;

-- Reuse commerce orders/items. Product orders retain their mandatory package FK.
ALTER TABLE orders DROP CONSTRAINT orders_kind_check;
ALTER TABLE orders ALTER COLUMN package_id DROP NOT NULL;
ALTER TABLE orders ADD CONSTRAINT orders_kind_check CHECK (kind IN ('REGISTRATION','RO','VOUCHER_PURCHASE'));
ALTER TABLE orders ADD CONSTRAINT orders_package_presence CHECK (
    (kind='VOUCHER_PURCHASE' AND package_id IS NULL) OR (kind<>'VOUCHER_PURCHASE' AND package_id IS NOT NULL)
);

-- One explicit group is one complete offer, never inferred from quantity multiples.
-- No price, rebate, minimum or equivalence-group seed/default is supplied.
CREATE TABLE voucher_purchase_groups (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    code text NOT NULL CHECK (btrim(code)<>'' AND octet_length(code)<=100),
    version integer NOT NULL CHECK (version>0),
    buyer_role text NOT NULL CHECK (buyer_role IN ('Member','Stokis','Master Stokis')),
    value_group_ref text NOT NULL CHECK (btrim(value_group_ref)<>'' AND octet_length(value_group_ref)<=100),
    minimum_vouchers integer NOT NULL CHECK (minimum_vouchers>0),
    voucher_quantity integer NOT NULL CHECK (voucher_quantity>=minimum_vouchers),
    gross_total_idr bigint NOT NULL CHECK (gross_total_idr>0),
    rebate_idr bigint NOT NULL CHECK (rebate_idr>=0 AND rebate_idr<gross_total_idr),
    payable_total_idr bigint GENERATED ALWAYS AS (gross_total_idr-rebate_idr) STORED,
    enabled boolean NOT NULL,
    configured_by bigint NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
    reason text NOT NULL CHECK (btrim(reason)<>'' AND octet_length(reason)<=1000),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE(code,buyer_role,version)
);

CREATE TABLE voucher_purchase_details (
    order_id bigint PRIMARY KEY,
    buyer_member_id bigint NOT NULL,
    order_kind text NOT NULL DEFAULT 'VOUCHER_PURCHASE' CHECK (order_kind='VOUCHER_PURCHASE'),
    group_id bigint NOT NULL REFERENCES voucher_purchase_groups(id) ON DELETE RESTRICT,
    key_hash bytea NOT NULL CHECK (octet_length(key_hash)=32),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    FOREIGN KEY(order_id,buyer_member_id,order_kind) REFERENCES orders(id,member_id,kind) ON DELETE RESTRICT,
    UNIQUE(buyer_member_id,key_hash)
);

-- This scope records confirmed company VC payments only, not registration/package proof.
CREATE TABLE payments (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    order_id bigint NOT NULL UNIQUE REFERENCES voucher_purchase_details(order_id) ON DELETE RESTRICT,
    provider text NOT NULL CHECK (btrim(provider)<>'' AND octet_length(provider)<=100),
    transaction_ref text NOT NULL CHECK (btrim(transaction_ref)<>'' AND octet_length(transaction_ref)<=200),
    amount_idr bigint NOT NULL CHECK (amount_idr>0),
    currency text NOT NULL CHECK (currency='IDR'),
    verified_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE(provider,transaction_ref),
    UNIQUE(id,order_id)
);
CREATE TABLE payment_events (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    provider text NOT NULL,
    event_ref text NOT NULL CHECK (btrim(event_ref)<>'' AND octet_length(event_ref)<=200),
    payment_id bigint NOT NULL REFERENCES payments(id) ON DELETE RESTRICT,
    recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE(provider,event_ref)
);
CREATE INDEX payment_events_payment_idx ON payment_events(payment_id,id);

CREATE TABLE voucher_purchase_issuances (
    voucher_id bigint PRIMARY KEY REFERENCES vouchers(id) ON DELETE RESTRICT,
    order_id bigint NOT NULL REFERENCES voucher_purchase_details(order_id) ON DELETE RESTRICT,
    payment_id bigint NOT NULL,
    ordinal integer NOT NULL CHECK (ordinal>0),
    code_ciphertext bytea NOT NULL CHECK (octet_length(code_ciphertext)=71),
    issued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    FOREIGN KEY(payment_id,order_id) REFERENCES payments(id,order_id) ON DELETE RESTRICT,
    UNIQUE(order_id,ordinal)
);

CREATE FUNCTION protect_voucher_purchase_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Voucher purchase history is immutable';
END;
$$;
DO $$DECLARE name text; BEGIN
    FOREACH name IN ARRAY ARRAY['voucher_purchase_groups','voucher_purchase_details','payments','payment_events','voucher_purchase_issuances'] LOOP
        EXECUTE format('CREATE TRIGGER immutable_voucher_purchase BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION protect_voucher_purchase_history()',name);
    END LOOP;
END$$;

CREATE FUNCTION stamp_voucher_purchase() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_TABLE_NAME='payments' THEN NEW.verified_at:=clock_timestamp();
    ELSIF TG_TABLE_NAME='payment_events' THEN
        NEW.recorded_at:=clock_timestamp();
        IF NOT EXISTS(SELECT 1 FROM payments WHERE id=NEW.payment_id AND provider=NEW.provider) THEN
            RAISE EXCEPTION 'Payment event provider mismatch'; END IF;
    ELSIF TG_TABLE_NAME='voucher_purchase_issuances' THEN
        NEW.issued_at:=clock_timestamp();
        IF NOT EXISTS(SELECT 1 FROM orders o JOIN voucher_purchase_details d ON d.order_id=o.id
            JOIN voucher_purchase_groups g ON g.id=d.group_id
            WHERE o.id=NEW.order_id AND o.status='payment_pending' AND NEW.ordinal<=g.voucher_quantity) THEN
            RAISE EXCEPTION 'Issuance requires pending purchase and configured ordinal'; END IF;
    ELSE NEW.created_at:=clock_timestamp(); END IF;
    IF TG_TABLE_NAME='voucher_purchase_groups' THEN
        IF NOT EXISTS(SELECT 1 FROM verification_superadmins s JOIN members m ON m.id=s.member_id
            WHERE s.member_id=NEW.configured_by AND s.enabled AND m.status='Aktif') THEN
            RAISE EXCEPTION 'Configuration requires active Superadmin'; END IF;
    END IF;
    RETURN NEW;
END;
$$;
DO $$DECLARE name text; BEGIN
    FOREACH name IN ARRAY ARRAY['voucher_purchase_groups','voucher_purchase_details','payments','payment_events','voucher_purchase_issuances'] LOOP
        EXECUTE format('CREATE TRIGGER server_voucher_purchase_time BEFORE INSERT ON %I FOR EACH ROW EXECUTE FUNCTION stamp_voucher_purchase()',name);
    END LOOP;
END$$;

CREATE FUNCTION guard_voucher_purchase_order() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP='INSERT' THEN
        IF NEW.kind='VOUCHER_PURCHASE' AND NEW.status<>'payment_pending' THEN
            RAISE EXCEPTION 'Voucher purchase must start pending'; END IF;
    ELSIF OLD.kind='VOUCHER_PURCHASE' OR NEW.kind='VOUCHER_PURCHASE' THEN
        IF NEW.kind<>OLD.kind OR NEW.member_id<>OLD.member_id OR NEW.package_id IS DISTINCT FROM OLD.package_id
           OR NEW.created_at<>OLD.created_at OR OLD.status<>'payment_pending' OR NEW.status<>'paid' THEN
            RAISE EXCEPTION 'Invalid voucher purchase mutation'; END IF;
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER orders_voucher_purchase_guard BEFORE INSERT OR UPDATE ON orders
FOR EACH ROW EXECUTE FUNCTION guard_voucher_purchase_order();

CREATE FUNCTION guard_voucher_purchase_item() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF EXISTS(SELECT 1 FROM orders WHERE id=OLD.order_id AND kind='VOUCHER_PURCHASE')
       OR (TG_OP='UPDATE' AND EXISTS(SELECT 1 FROM orders WHERE id=NEW.order_id AND kind='VOUCHER_PURCHASE')) THEN
        RAISE EXCEPTION 'Voucher purchase item is immutable'; END IF;
    IF TG_OP='DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER order_items_voucher_purchase_guard BEFORE UPDATE OR DELETE ON order_items
FOR EACH ROW EXECUTE FUNCTION guard_voucher_purchase_item();

-- Deferred checks reject incomplete orders/issuance even when SQL bypasses service code.
CREATE FUNCTION check_voucher_purchase_complete() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE oid bigint; purchase record; expected integer; n integer;
BEGIN
    IF TG_TABLE_NAME='orders' THEN oid:=NEW.id; ELSE oid:=NEW.order_id; END IF;
    IF NOT EXISTS(SELECT 1 FROM orders WHERE id=oid AND kind='VOUCHER_PURCHASE') THEN RETURN NULL; END IF;
    SELECT o.status,o.member_id,d.group_id,g.voucher_quantity,g.payable_total_idr
      INTO purchase FROM orders o JOIN voucher_purchase_details d ON d.order_id=o.id
      JOIN voucher_purchase_groups g ON g.id=d.group_id WHERE o.id=oid;
    IF NOT FOUND THEN RAISE EXCEPTION 'Voucher purchase detail missing'; END IF;
    expected:=purchase.voucher_quantity;
    IF (SELECT count(*) FROM order_items WHERE order_id=oid)<>1 OR NOT EXISTS(
        SELECT 1 FROM order_items WHERE order_id=oid AND quantity=expected
        AND line_total_idr=purchase.payable_total_idr AND product_type_snapshot='VOUCHER'
        AND sku_ref='VC-GROUP:'||purchase.group_id
    ) THEN RAISE EXCEPTION 'Voucher purchase snapshot mismatch'; END IF;
    SELECT count(*) INTO n FROM voucher_purchase_issuances WHERE order_id=oid;
    IF purchase.status='payment_pending' THEN
        IF n<>0 OR EXISTS(SELECT 1 FROM payments WHERE order_id=oid) THEN
            RAISE EXCEPTION 'Unpaid purchase cannot issue vouchers'; END IF;
    ELSIF purchase.status='paid' THEN
        IF n<>expected OR NOT EXISTS(SELECT 1 FROM payments WHERE order_id=oid
            AND amount_idr=purchase.payable_total_idr AND currency='IDR') OR EXISTS(
            SELECT 1 FROM voucher_purchase_issuances i JOIN vouchers v ON v.id=i.voucher_id
            JOIN payments p ON p.id=i.payment_id WHERE i.order_id=oid AND (
                i.ordinal>expected OR v.payment_confirmed_at IS DISTINCT FROM p.verified_at
                OR octet_length(v.code_hash)<>32 OR NOT EXISTS(
                    SELECT 1 FROM voucher_ownership_history h WHERE h.voucher_id=v.id
                    AND h.from_member_id IS NULL AND h.to_member_id=purchase.member_id
                    AND h.verification_ref='company-payment:'||p.id)
                OR NOT EXISTS(SELECT 1 FROM voucher_ownerships w WHERE w.voucher_id=v.id))
        ) THEN RAISE EXCEPTION 'Voucher issuance must be complete and verified'; END IF;
        IF NOT EXISTS(SELECT 1 FROM payment_events e JOIN payments p ON p.id=e.payment_id
            WHERE p.order_id=oid AND e.provider=p.provider) THEN
            RAISE EXCEPTION 'Payment event evidence missing'; END IF;
    ELSE RAISE EXCEPTION 'Unsupported voucher purchase status'; END IF;
    RETURN NULL;
END;
$$;
DO $$DECLARE name text; BEGIN
    FOREACH name IN ARRAY ARRAY['orders','order_items','voucher_purchase_details','payments'] LOOP
        EXECUTE format('CREATE CONSTRAINT TRIGGER voucher_purchase_complete AFTER INSERT OR UPDATE ON %I DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_voucher_purchase_complete()',name);
    END LOOP;
END$$;

COMMIT;
