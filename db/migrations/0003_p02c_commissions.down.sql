BEGIN;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM commission_allocations)
       OR EXISTS (SELECT 1 FROM hsu_matrix_positions)
       OR EXISTS (SELECT 1 FROM registration_commission_configs)
       OR EXISTS (SELECT 1 FROM ro_commission_configs) THEN
        RAISE EXCEPTION 'P02-C rollback refused: tables contain data';
    END IF;
END;
$$;

DROP TABLE commission_allocations;
DROP FUNCTION check_commission_allocation_source();
DROP TABLE hsu_matrix_positions;
DROP FUNCTION check_hsu_matrix_depth();
DROP TABLE ro_commission_configs;
DROP TABLE registration_commission_configs;
DROP FUNCTION reject_p02c_history_change();
ALTER TABLE registrations DROP CONSTRAINT registrations_id_member_unique;

COMMIT;
