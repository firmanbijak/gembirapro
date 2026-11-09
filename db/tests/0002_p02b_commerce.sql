-- Run only in hepipro_p02a_test after P02-A and P02-B up.
-- All synthetic rows are rolled back; identity sequences can still advance.
BEGIN;

DO $$
DECLARE
    sponsor_id bigint;
    member_1 bigint;
    member_2 bigint;
    member_3 bigint;
    registration_package bigint;
    ro_package bigint;
    registration_order_1 bigint;
    registration_order_2 bigint;
    registration_order_3 bigint;
    ro_order_1 bigint;
    voucher_1 bigint;
    voucher_unpaid bigint;
    voucher_blocked bigint;
    registration_1 bigint;
    registration_2 bigint;
    registration_3 bigint;
BEGIN
    INSERT INTO members (status) VALUES ('Aktif') RETURNING id INTO sponsor_id;
    INSERT INTO members (status, sponsor_id) VALUES ('Aktif', sponsor_id)
        RETURNING id INTO member_1;
    INSERT INTO members (status, sponsor_id) VALUES ('Pending', sponsor_id)
        RETURNING id INTO member_2;
    INSERT INTO members (status, sponsor_id) VALUES ('Pending', sponsor_id)
        RETURNING id INTO member_3;

    INSERT INTO packages (kind, code, name, is_active)
        VALUES ('REGISTRATION', 'TEST-A', 'Test registration', true)
        RETURNING id INTO registration_package;
    INSERT INTO packages (kind, code, name, is_active)
        VALUES ('RO', 'TEST-A', 'Test repeat order', true)
        RETURNING id INTO ro_package;

    INSERT INTO vouchers (code_hash, payment_confirmed_at)
        VALUES (decode(repeat('aa', 32), 'hex'), now())
        RETURNING id INTO voucher_1;
    INSERT INTO vouchers (code_hash)
        VALUES (decode(repeat('bb', 32), 'hex'))
        RETURNING id INTO voucher_unpaid;
    INSERT INTO vouchers (code_hash, payment_confirmed_at, blocked_at)
        VALUES (decode(repeat('cc', 32), 'hex'), now(), now())
        RETURNING id INTO voucher_blocked;

    INSERT INTO orders (member_id, package_id, kind, status)
        VALUES (member_1, registration_package, 'REGISTRATION', 'created')
        RETURNING id INTO registration_order_1;
    INSERT INTO order_items (order_id, sku_ref, quantity, line_total_idr)
        VALUES (registration_order_1, 'TEST-SKU-A', 1, 0);

    INSERT INTO registrations (member_id, order_id, voucher_id)
        VALUES (member_1, registration_order_1, voucher_1)
        RETURNING id INTO registration_1;
    INSERT INTO voucher_redemptions
        (voucher_id, registration_id, redeemed_by_member_id)
        VALUES (voucher_1, registration_1, member_1);

    BEGIN
        INSERT INTO voucher_redemptions
            (voucher_id, registration_id, redeemed_by_member_id)
            VALUES (voucher_1, registration_1, member_1);
        RAISE EXCEPTION 'Voucher was redeemed twice';
    EXCEPTION WHEN unique_violation THEN NULL;
    END;

    BEGIN
        UPDATE voucher_redemptions SET redeemed_at = now()
         WHERE voucher_id = voucher_1;
        RAISE EXCEPTION 'Redemption was mutable';
    EXCEPTION WHEN raise_exception THEN
        IF SQLERRM <> 'Voucher redemption is immutable' THEN RAISE; END IF;
    END;

    BEGIN
        INSERT INTO orders (member_id, package_id, kind, status)
            VALUES (member_1, registration_package, 'RO', 'created');
        RAISE EXCEPTION 'RO accepted a registration package';
    EXCEPTION WHEN foreign_key_violation THEN NULL;
    END;

    INSERT INTO orders (member_id, package_id, kind, status)
        VALUES (member_1, ro_package, 'RO', 'created')
        RETURNING id INTO ro_order_1;
    INSERT INTO orders (member_id, package_id, kind, status)
        VALUES (member_1, ro_package, 'RO', 'created');
    IF (SELECT count(*) FROM orders WHERE member_id = member_1 AND kind = 'RO') <> 2 THEN
        RAISE EXCEPTION 'Repeat orders were not stored separately';
    END IF;

    BEGIN
        INSERT INTO registrations (member_id, order_id, voucher_id)
            VALUES (member_3, ro_order_1, voucher_blocked);
        RAISE EXCEPTION 'Registration accepted an RO order';
    EXCEPTION WHEN foreign_key_violation THEN NULL;
    END;

    INSERT INTO orders (member_id, package_id, kind, status)
        VALUES (member_2, registration_package, 'REGISTRATION', 'created')
        RETURNING id INTO registration_order_2;
    INSERT INTO registrations (member_id, order_id, voucher_id)
        VALUES (member_2, registration_order_2, voucher_unpaid)
        RETURNING id INTO registration_2;

    BEGIN
        INSERT INTO voucher_redemptions
            (voucher_id, registration_id, redeemed_by_member_id)
            VALUES (voucher_unpaid, registration_2, member_2);
        RAISE EXCEPTION 'Unpaid voucher was redeemed';
    EXCEPTION WHEN raise_exception THEN
        IF SQLERRM <> 'Voucher is not confirmed and available' THEN RAISE; END IF;
    END;

    INSERT INTO orders (member_id, package_id, kind, status)
        VALUES (member_3, registration_package, 'REGISTRATION', 'created')
        RETURNING id INTO registration_order_3;
    INSERT INTO registrations (member_id, order_id, voucher_id)
        VALUES (member_3, registration_order_3, voucher_blocked)
        RETURNING id INTO registration_3;

    BEGIN
        INSERT INTO voucher_redemptions
            (voucher_id, registration_id, redeemed_by_member_id)
            VALUES (voucher_blocked, registration_3, member_3);
        RAISE EXCEPTION 'Blocked voucher was redeemed';
    EXCEPTION WHEN raise_exception THEN
        IF SQLERRM <> 'Voucher is not confirmed and available' THEN RAISE; END IF;
    END;

    IF NOT EXISTS (
        SELECT 1 FROM pg_indexes
        WHERE schemaname = current_schema()
          AND tablename = 'orders' AND indexname = 'orders_member_id_id_idx'
    ) OR NOT EXISTS (
        SELECT 1 FROM pg_indexes
        WHERE schemaname = current_schema()
          AND tablename = 'order_items' AND indexname = 'order_items_order_id_id_idx'
    ) THEN
        RAISE EXCEPTION 'P02-B index is missing';
    END IF;
END;
$$;

ROLLBACK;
