-- Run only on disposable hepipro_p02a_test after P02-A/B/C up.
-- Synthetic rows roll back; identity sequences may advance.
BEGIN;

DO $$
DECLARE
    owner_id bigint;
    root_id bigint;
    child_id bigint;
    second_child_id bigint;
    reg_package bigint;
    ro_package bigint;
    reg_order bigint;
    child_reg_order bigint;
    reg_item bigint;
    ro_order bigint;
    ro_item bigint;
    voucher_id bigint;
    root_reg bigint;
    child_reg bigint;
    second_reg bigint;
    root_position bigint;
    child_position bigint;
    reg_config bigint;
    ro_zero_config bigint;
    ro_active_config bigint;
BEGIN
    INSERT INTO members (status) VALUES ('Aktif') RETURNING id INTO owner_id;
    INSERT INTO members (status, sponsor_id) VALUES ('Aktif', owner_id) RETURNING id INTO root_id;
    INSERT INTO members (status, sponsor_id) VALUES ('Aktif', root_id) RETURNING id INTO child_id;
    INSERT INTO members (status, sponsor_id) VALUES ('Aktif', root_id) RETURNING id INTO second_child_id;
    INSERT INTO packages (kind, code, name) VALUES ('REGISTRATION', 'P02C-REG', 'Test') RETURNING id INTO reg_package;
    INSERT INTO packages (kind, code, name) VALUES ('RO', 'P02C-RO', 'Test') RETURNING id INTO ro_package;

    INSERT INTO registration_commission_configs (package_id, version, hs_first5_idr, hs_6plus_idr, hg_gen_1_idr, hsu_idr)
        VALUES (reg_package, 1, 800000, 1000000, 25000, 200000) RETURNING id INTO reg_config;
    INSERT INTO ro_commission_configs (package_id, version)
        VALUES (ro_package, 1) RETURNING id INTO ro_zero_config;
    IF (SELECT hs_idr + hg_gen_1_idr + hg_gen_10_idr + hsu_idr
        FROM ro_commission_configs WHERE id = ro_zero_config) <> 0 THEN
        RAISE EXCEPTION 'RO amounts do not default to zero';
    END IF;
    INSERT INTO ro_commission_configs (package_id, version, hs_idr, hg_gen_1_idr, hg_gen_10_idr, hsu_idr)
        VALUES (ro_package, 2, 100, 25, 10, 200) RETURNING id INTO ro_active_config;

    BEGIN
        INSERT INTO ro_commission_configs (package_id, version) VALUES (ro_package, 2);
        RAISE EXCEPTION 'Duplicate config version was accepted';
    EXCEPTION WHEN unique_violation THEN NULL;
    END;
    BEGIN
        INSERT INTO ro_commission_configs (package_id, version, hs_idr) VALUES (ro_package, 3, -1);
        RAISE EXCEPTION 'Negative amount was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
        INSERT INTO ro_commission_configs (package_id, version) VALUES (reg_package, 1);
        RAISE EXCEPTION 'Wrong package kind was accepted';
    EXCEPTION WHEN foreign_key_violation THEN NULL;
    END;
    BEGIN
        UPDATE ro_commission_configs SET hs_idr = 101 WHERE id = ro_active_config;
        RAISE EXCEPTION 'Config history was mutable';
    EXCEPTION WHEN raise_exception THEN
        IF SQLERRM <> 'P02-C history is immutable' THEN RAISE; END IF;
    END;

    -- First Order registrations source every matrix position.
    INSERT INTO vouchers (code_hash) VALUES (decode(repeat('a1', 32), 'hex')) RETURNING id INTO voucher_id;
    INSERT INTO orders (member_id, package_id, kind, status)
        VALUES (root_id, reg_package, 'REGISTRATION', 'test') RETURNING id INTO reg_order;
    INSERT INTO registrations (member_id, order_id, voucher_id)
        VALUES (root_id, reg_order, voucher_id) RETURNING id INTO root_reg;
    INSERT INTO vouchers (code_hash) VALUES (decode(repeat('a2', 32), 'hex')) RETURNING id INTO voucher_id;
    INSERT INTO orders (member_id, package_id, kind, status)
        VALUES (child_id, reg_package, 'REGISTRATION', 'test') RETURNING id INTO reg_order;
    child_reg_order := reg_order;
    INSERT INTO order_items (order_id, sku_ref, quantity, line_total_idr)
        VALUES (child_reg_order, 'P02C-REG-SKU', 1, 1000) RETURNING id INTO reg_item;
    INSERT INTO registrations (member_id, order_id, voucher_id)
        VALUES (child_id, reg_order, voucher_id) RETURNING id INTO child_reg;
    INSERT INTO vouchers (code_hash) VALUES (decode(repeat('a3', 32), 'hex')) RETURNING id INTO voucher_id;
    INSERT INTO orders (member_id, package_id, kind, status)
        VALUES (second_child_id, reg_package, 'REGISTRATION', 'test') RETURNING id INTO reg_order;
    INSERT INTO registrations (member_id, order_id, voucher_id)
        VALUES (second_child_id, reg_order, voucher_id) RETURNING id INTO second_reg;

    INSERT INTO hsu_matrix_positions (owner_member_id, root_member_id, member_id, registration_id, depth)
        VALUES (owner_id, root_id, root_id, root_reg, 0) RETURNING id INTO root_position;
    INSERT INTO hsu_matrix_positions (owner_member_id, root_member_id, member_id, registration_id,
        parent_position_id, child_slot, depth)
        VALUES (owner_id, root_id, child_id, child_reg, root_position, 1, 1)
        RETURNING id INTO child_position;
    BEGIN
        INSERT INTO hsu_matrix_positions (owner_member_id, root_member_id, member_id, registration_id,
            parent_position_id, child_slot, depth)
            VALUES (owner_id, root_id, second_child_id, second_reg, root_position, 6, 1);
        RAISE EXCEPTION 'Matrix sixth slot was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
        INSERT INTO hsu_matrix_positions (owner_member_id, root_member_id, member_id, registration_id,
            parent_position_id, child_slot, depth)
            VALUES (owner_id, root_id, second_child_id, second_reg, root_position, 1, 1);
        RAISE EXCEPTION 'Duplicate matrix slot was accepted';
    EXCEPTION WHEN unique_violation THEN NULL;
    END;
    BEGIN
        INSERT INTO hsu_matrix_positions (owner_member_id, root_member_id, member_id, registration_id,
            parent_position_id, child_slot, depth)
            VALUES (owner_id, root_id, second_child_id, second_reg, root_position, 2, 3);
        RAISE EXCEPTION 'Incorrect matrix depth was accepted';
    EXCEPTION WHEN raise_exception THEN
        IF SQLERRM <> 'Matrix depth must follow parent' THEN RAISE; END IF;
    END;
    INSERT INTO hsu_matrix_positions (owner_member_id, root_member_id, member_id, registration_id,
        parent_position_id, child_slot, depth)
        VALUES (owner_id, root_id, second_child_id, second_reg, child_position, 5, 2);

    INSERT INTO commission_allocations (order_id, order_item_id, beneficiary_member_id,
        commission_kind, amount_idr, registration_config_id)
        VALUES (child_reg_order, reg_item, root_id, 'HS', 800000, reg_config);

    INSERT INTO orders (member_id, package_id, kind, status)
        VALUES (child_id, ro_package, 'RO', 'test') RETURNING id INTO ro_order;
    INSERT INTO order_items (order_id, sku_ref, quantity, line_total_idr)
        VALUES (ro_order, 'P02C-SKU', 1, 1000) RETURNING id INTO ro_item;

    BEGIN
        INSERT INTO commission_allocations (order_id, order_item_id, beneficiary_member_id,
            commission_kind, amount_idr, ro_config_id)
            VALUES (ro_order, ro_item, root_id, 'HS', 100, ro_zero_config);
        RAISE EXCEPTION 'Zero RO config produced allocation';
    EXCEPTION WHEN raise_exception THEN
        IF SQLERRM <> 'Allocation amount is not configured' THEN RAISE; END IF;
    END;
    INSERT INTO commission_allocations (order_id, order_item_id, beneficiary_member_id,
        commission_kind, amount_idr, ro_config_id)
        VALUES (ro_order, ro_item, root_id, 'HS', 100, ro_active_config);
    BEGIN
        INSERT INTO commission_allocations (order_id, order_item_id, beneficiary_member_id,
            commission_kind, amount_idr, ro_config_id)
            VALUES (ro_order, ro_item, root_id, 'HS', 100, ro_active_config);
        RAISE EXCEPTION 'Duplicate HS allocation was accepted';
    EXCEPTION WHEN unique_violation THEN NULL;
    END;
    INSERT INTO commission_allocations (order_id, order_item_id, beneficiary_member_id,
        commission_kind, generation, amount_idr, ro_config_id)
        VALUES (ro_order, ro_item, owner_id, 'HG', 1, 25, ro_active_config);
    INSERT INTO commission_allocations (order_id, order_item_id, beneficiary_member_id,
        commission_kind, generation, amount_idr, ro_config_id)
        VALUES (ro_order, ro_item, owner_id, 'HG', 10, 10, ro_active_config);
    BEGIN
        INSERT INTO commission_allocations (order_id, order_item_id, beneficiary_member_id,
            commission_kind, generation, amount_idr, ro_config_id)
            VALUES (ro_order, ro_item, owner_id, 'HG', 11, 25, ro_active_config);
        RAISE EXCEPTION 'HG Gen 11 was accepted';
    EXCEPTION WHEN raise_exception THEN
        IF SQLERRM <> 'Allocation amount is not configured' THEN RAISE; END IF;
    END;
    INSERT INTO commission_allocations (order_id, order_item_id, beneficiary_member_id,
        commission_kind, amount_idr, ro_config_id, hsu_matrix_position_id)
        VALUES (ro_order, ro_item, owner_id, 'HSU', 200, ro_active_config, child_position);
    BEGIN
        INSERT INTO commission_allocations (order_id, order_item_id, beneficiary_member_id,
            commission_kind, amount_idr, ro_config_id, hsu_matrix_position_id)
            VALUES (ro_order, ro_item, root_id, 'HSU', 200, ro_active_config, child_position);
        RAISE EXCEPTION 'Wrong HSU beneficiary was accepted';
    EXCEPTION WHEN raise_exception THEN
        IF SQLERRM <> 'HSU beneficiary is not matrix owner' THEN RAISE; END IF;
    END;
    BEGIN
        INSERT INTO commission_allocations (order_id, order_item_id, beneficiary_member_id,
            commission_kind, amount_idr, registration_config_id)
            VALUES (ro_order, ro_item, root_id, 'HS', 800000, reg_config);
        RAISE EXCEPTION 'Registration config was accepted for RO';
    EXCEPTION WHEN raise_exception THEN
        IF SQLERRM <> 'Allocation RO config/package mismatch' THEN RAISE; END IF;
    END;
    BEGIN
        UPDATE commission_allocations SET amount_idr = 1 WHERE order_id = ro_order;
        RAISE EXCEPTION 'Allocation history was mutable';
    EXCEPTION WHEN raise_exception THEN
        IF SQLERRM <> 'P02-C history is immutable' THEN RAISE; END IF;
    END;
    IF (SELECT count(*) FROM commission_allocations WHERE order_id = ro_order) <> 4 THEN
        RAISE EXCEPTION 'Expected HS, HG Gen 1/10, and HSU allocations';
    END IF;
END;
$$;

ROLLBACK;
