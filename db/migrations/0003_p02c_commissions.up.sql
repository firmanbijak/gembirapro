BEGIN;

-- A version is an immutable set of Rupiah amounts. NULL registration amounts
-- remain undecided; RO starts at zero. No version is activated by this schema.
CREATE TABLE registration_commission_configs (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    package_id bigint NOT NULL,
    package_kind text NOT NULL DEFAULT 'REGISTRATION' CHECK (package_kind = 'REGISTRATION'),
    version integer NOT NULL CHECK (version > 0),
    hs_first5_idr bigint CHECK (hs_first5_idr >= 0),
    hs_6plus_idr bigint CHECK (hs_6plus_idr >= 0),
    hg_gen_1_idr bigint CHECK (hg_gen_1_idr >= 0),
    hg_gen_2_idr bigint CHECK (hg_gen_2_idr >= 0),
    hg_gen_3_idr bigint CHECK (hg_gen_3_idr >= 0),
    hg_gen_4_idr bigint CHECK (hg_gen_4_idr >= 0),
    hg_gen_5_idr bigint CHECK (hg_gen_5_idr >= 0),
    hg_gen_6_idr bigint CHECK (hg_gen_6_idr >= 0),
    hg_gen_7_idr bigint CHECK (hg_gen_7_idr >= 0),
    hg_gen_8_idr bigint CHECK (hg_gen_8_idr >= 0),
    hg_gen_9_idr bigint CHECK (hg_gen_9_idr >= 0),
    hg_gen_10_idr bigint CHECK (hg_gen_10_idr >= 0),
    hsu_idr bigint CHECK (hsu_idr >= 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT registration_commission_configs_package_fk FOREIGN KEY (package_id, package_kind)
        REFERENCES packages (id, kind) ON UPDATE RESTRICT ON DELETE RESTRICT,
    CONSTRAINT registration_commission_configs_version_unique UNIQUE (package_id, version),
    CONSTRAINT registration_commission_configs_id_package_unique UNIQUE (id, package_id)
);

CREATE TABLE ro_commission_configs (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    package_id bigint NOT NULL,
    package_kind text NOT NULL DEFAULT 'RO' CHECK (package_kind = 'RO'),
    version integer NOT NULL CHECK (version > 0),
    hs_idr bigint NOT NULL DEFAULT 0 CHECK (hs_idr >= 0),
    hg_gen_1_idr bigint NOT NULL DEFAULT 0 CHECK (hg_gen_1_idr >= 0),
    hg_gen_2_idr bigint NOT NULL DEFAULT 0 CHECK (hg_gen_2_idr >= 0),
    hg_gen_3_idr bigint NOT NULL DEFAULT 0 CHECK (hg_gen_3_idr >= 0),
    hg_gen_4_idr bigint NOT NULL DEFAULT 0 CHECK (hg_gen_4_idr >= 0),
    hg_gen_5_idr bigint NOT NULL DEFAULT 0 CHECK (hg_gen_5_idr >= 0),
    hg_gen_6_idr bigint NOT NULL DEFAULT 0 CHECK (hg_gen_6_idr >= 0),
    hg_gen_7_idr bigint NOT NULL DEFAULT 0 CHECK (hg_gen_7_idr >= 0),
    hg_gen_8_idr bigint NOT NULL DEFAULT 0 CHECK (hg_gen_8_idr >= 0),
    hg_gen_9_idr bigint NOT NULL DEFAULT 0 CHECK (hg_gen_9_idr >= 0),
    hg_gen_10_idr bigint NOT NULL DEFAULT 0 CHECK (hg_gen_10_idr >= 0),
    hsu_idr bigint NOT NULL DEFAULT 0 CHECK (hsu_idr >= 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT ro_commission_configs_package_fk FOREIGN KEY (package_id, package_kind)
        REFERENCES packages (id, kind) ON UPDATE RESTRICT ON DELETE RESTRICT,
    CONSTRAINT ro_commission_configs_version_unique UNIQUE (package_id, version),
    CONSTRAINT ro_commission_configs_id_package_unique UNIQUE (id, package_id)
);

CREATE FUNCTION reject_p02c_history_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'P02-C history is immutable';
END;
$$;

CREATE TRIGGER registration_commission_configs_immutable
BEFORE UPDATE OR DELETE ON registration_commission_configs
FOR EACH ROW EXECUTE FUNCTION reject_p02c_history_change();
CREATE TRIGGER ro_commission_configs_immutable
BEFORE UPDATE OR DELETE ON ro_commission_configs
FOR EACH ROW EXECUTE FUNCTION reject_p02c_history_change();

-- Positions are sourced only from First Order registrations. A root occupies
-- depth 0; every non-root position takes one of five slots under its parent.
ALTER TABLE registrations ADD CONSTRAINT registrations_id_member_unique UNIQUE (id, member_id);

CREATE TABLE hsu_matrix_positions (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    owner_member_id bigint NOT NULL REFERENCES members (id) ON DELETE RESTRICT,
    root_member_id bigint NOT NULL REFERENCES members (id) ON DELETE RESTRICT,
    member_id bigint NOT NULL REFERENCES members (id) ON DELETE RESTRICT,
    registration_id bigint NOT NULL,
    parent_position_id bigint,
    child_slot smallint CHECK (child_slot BETWEEN 1 AND 5),
    depth integer NOT NULL CHECK (depth >= 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT hsu_matrix_positions_registration_fk FOREIGN KEY (registration_id, member_id)
        REFERENCES registrations (id, member_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
    CONSTRAINT hsu_matrix_positions_parent_fk FOREIGN KEY (parent_position_id, owner_member_id, root_member_id)
        REFERENCES hsu_matrix_positions (id, owner_member_id, root_member_id)
        ON UPDATE RESTRICT ON DELETE RESTRICT,
    CONSTRAINT hsu_matrix_positions_root_check CHECK (
        (parent_position_id IS NULL AND child_slot IS NULL AND depth = 0 AND member_id = root_member_id)
        OR (parent_position_id IS NOT NULL AND child_slot IS NOT NULL AND depth > 0)
    ),
    CONSTRAINT hsu_matrix_positions_id_scope_unique UNIQUE (id, owner_member_id, root_member_id),
    CONSTRAINT hsu_matrix_positions_registration_unique UNIQUE (registration_id),
    CONSTRAINT hsu_matrix_positions_member_unique UNIQUE (owner_member_id, root_member_id, member_id),
    CONSTRAINT hsu_matrix_positions_slot_unique UNIQUE (parent_position_id, child_slot)
);
CREATE UNIQUE INDEX hsu_matrix_positions_one_root_idx
    ON hsu_matrix_positions (owner_member_id, root_member_id) WHERE parent_position_id IS NULL;
CREATE INDEX hsu_matrix_positions_owner_depth_idx
    ON hsu_matrix_positions (owner_member_id, root_member_id, depth);
CREATE INDEX hsu_matrix_positions_parent_idx ON hsu_matrix_positions (parent_position_id);

CREATE FUNCTION check_hsu_matrix_depth() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent_depth integer;
BEGIN
    IF NEW.parent_position_id IS NOT NULL THEN
        SELECT depth INTO parent_depth FROM hsu_matrix_positions WHERE id = NEW.parent_position_id;
        IF parent_depth IS NULL OR NEW.depth <> parent_depth + 1 THEN
            RAISE EXCEPTION 'Matrix depth must follow parent';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER hsu_matrix_positions_depth_guard
BEFORE INSERT ON hsu_matrix_positions
FOR EACH ROW EXECUTE FUNCTION check_hsu_matrix_depth();
CREATE TRIGGER hsu_matrix_positions_immutable
BEFORE UPDATE OR DELETE ON hsu_matrix_positions
FOR EACH ROW EXECUTE FUNCTION reject_p02c_history_change();

-- Allocation records are only storage; nothing here evaluates eligibility or
-- posts balances. One order can receive at most one HS, one HSU, and one HG
-- per generation. A zero nominal cannot create an allocation.
CREATE TABLE commission_allocations (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    order_id bigint NOT NULL REFERENCES orders (id) ON DELETE RESTRICT,
    order_item_id bigint NOT NULL REFERENCES order_items (id) ON DELETE RESTRICT,
    beneficiary_member_id bigint NOT NULL REFERENCES members (id) ON DELETE RESTRICT,
    commission_kind text NOT NULL CHECK (commission_kind IN ('HS', 'HG', 'HSU')),
    generation smallint,
    amount_idr bigint NOT NULL CHECK (amount_idr > 0),
    registration_config_id bigint,
    ro_config_id bigint,
    hsu_matrix_position_id bigint REFERENCES hsu_matrix_positions (id) ON DELETE RESTRICT,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT commission_allocations_generation_check CHECK (
        (commission_kind = 'HG' AND generation BETWEEN 1 AND 10)
        OR (commission_kind IN ('HS', 'HSU') AND generation IS NULL)
    ),
    CONSTRAINT commission_allocations_config_check CHECK (
        (registration_config_id IS NOT NULL AND ro_config_id IS NULL)
        OR (registration_config_id IS NULL AND ro_config_id IS NOT NULL)
    ),
    CONSTRAINT commission_allocations_matrix_check CHECK (
        (commission_kind = 'HSU' AND hsu_matrix_position_id IS NOT NULL)
        OR (commission_kind <> 'HSU' AND hsu_matrix_position_id IS NULL)
    ),
    CONSTRAINT commission_allocations_registration_config_fk FOREIGN KEY (registration_config_id)
        REFERENCES registration_commission_configs (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
    CONSTRAINT commission_allocations_ro_config_fk FOREIGN KEY (ro_config_id)
        REFERENCES ro_commission_configs (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
    CONSTRAINT commission_allocations_order_kind_gen_unique
        UNIQUE NULLS NOT DISTINCT (order_id, commission_kind, generation)
);
CREATE INDEX commission_allocations_beneficiary_idx
    ON commission_allocations (beneficiary_member_id, id DESC);
CREATE INDEX commission_allocations_item_idx ON commission_allocations (order_item_id);
CREATE INDEX commission_allocations_registration_config_idx
    ON commission_allocations (registration_config_id) WHERE registration_config_id IS NOT NULL;
CREATE INDEX commission_allocations_ro_config_idx
    ON commission_allocations (ro_config_id) WHERE ro_config_id IS NOT NULL;
CREATE INDEX commission_allocations_matrix_idx
    ON commission_allocations (hsu_matrix_position_id) WHERE hsu_matrix_position_id IS NOT NULL;

CREATE FUNCTION check_commission_allocation_source() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    order_kind text;
    order_package_id bigint;
    item_order_id bigint;
    config_package_id bigint;
    configured_amount bigint;
    hs_first5 bigint;
    hs_6plus bigint;
    matrix_owner bigint;
BEGIN
    SELECT kind, package_id INTO order_kind, order_package_id FROM orders WHERE id = NEW.order_id;
    SELECT order_id INTO item_order_id FROM order_items WHERE id = NEW.order_item_id;
    IF order_kind IS NULL OR item_order_id IS DISTINCT FROM NEW.order_id THEN
        RAISE EXCEPTION 'Allocation source order/item mismatch';
    END IF;
    IF order_kind = 'REGISTRATION' THEN
        SELECT package_id, hs_first5_idr, hs_6plus_idr,
               CASE NEW.commission_kind
                   WHEN 'HG' THEN (ARRAY[hg_gen_1_idr, hg_gen_2_idr, hg_gen_3_idr,
                       hg_gen_4_idr, hg_gen_5_idr, hg_gen_6_idr, hg_gen_7_idr,
                       hg_gen_8_idr, hg_gen_9_idr, hg_gen_10_idr])[NEW.generation]
                   WHEN 'HSU' THEN hsu_idr
               END
          INTO config_package_id, hs_first5, hs_6plus, configured_amount
          FROM registration_commission_configs
            WHERE id = NEW.registration_config_id;
        IF NEW.ro_config_id IS NOT NULL OR config_package_id IS DISTINCT FROM order_package_id THEN
            RAISE EXCEPTION 'Allocation registration config/package mismatch';
        END IF;
        IF NEW.commission_kind = 'HS' THEN
            IF NEW.amount_idr IS DISTINCT FROM hs_first5 AND NEW.amount_idr IS DISTINCT FROM hs_6plus THEN
                RAISE EXCEPTION 'Registration HS amount is not configured';
            END IF;
        ELSIF NEW.amount_idr IS DISTINCT FROM configured_amount THEN
            RAISE EXCEPTION 'Allocation amount is not configured';
        END IF;
    ELSE
        SELECT package_id,
               CASE NEW.commission_kind
                   WHEN 'HS' THEN hs_idr
                   WHEN 'HG' THEN (ARRAY[hg_gen_1_idr, hg_gen_2_idr, hg_gen_3_idr,
                       hg_gen_4_idr, hg_gen_5_idr, hg_gen_6_idr, hg_gen_7_idr,
                       hg_gen_8_idr, hg_gen_9_idr, hg_gen_10_idr])[NEW.generation]
                   WHEN 'HSU' THEN hsu_idr
               END
          INTO config_package_id, configured_amount
          FROM ro_commission_configs
            WHERE id = NEW.ro_config_id;
        IF NEW.registration_config_id IS NOT NULL OR config_package_id IS DISTINCT FROM order_package_id THEN
            RAISE EXCEPTION 'Allocation RO config/package mismatch';
        END IF;
        IF NEW.amount_idr IS DISTINCT FROM configured_amount THEN
            RAISE EXCEPTION 'Allocation amount is not configured';
        END IF;
    END IF;
    IF NEW.commission_kind = 'HSU' THEN
        SELECT owner_member_id INTO matrix_owner FROM hsu_matrix_positions
            WHERE id = NEW.hsu_matrix_position_id;
        IF matrix_owner IS DISTINCT FROM NEW.beneficiary_member_id THEN
            RAISE EXCEPTION 'HSU beneficiary is not matrix owner';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER commission_allocations_source_guard
BEFORE INSERT ON commission_allocations
FOR EACH ROW EXECUTE FUNCTION check_commission_allocation_source();
CREATE TRIGGER commission_allocations_immutable
BEFORE UPDATE OR DELETE ON commission_allocations
FOR EACH ROW EXECUTE FUNCTION reject_p02c_history_change();

COMMIT;
