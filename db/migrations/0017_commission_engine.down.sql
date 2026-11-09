BEGIN;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM commission_runs) OR EXISTS(SELECT 1 FROM commission_config_audit) OR EXISTS(SELECT 1 FROM commission_closings) OR EXISTS(SELECT 1 FROM member_closing_totals) THEN
 RAISE EXCEPTION 'Rollback refused: commission history exists'; END IF;
END $$;
DROP TRIGGER commission_product_order_immutable ON orders;
DROP TRIGGER commission_product_line_immutable ON order_items;
DROP FUNCTION protect_commission_source_history();
DROP TRIGGER commission_allocation_snapshot ON commission_allocations;
DROP FUNCTION check_commission_allocation_snapshot();
ALTER TABLE commission_allocations DROP CONSTRAINT commission_allocation_run_fk;
DROP TABLE commission_closings;
DROP FUNCTION check_closing_total_complete();
DROP FUNCTION check_commission_closing();
DROP TABLE commission_runs;
DROP FUNCTION check_commission_run_complete();
DROP FUNCTION check_commission_run();
DROP TABLE member_closing_totals;
DROP FUNCTION protect_valid_closing_total();
DROP TABLE commission_config_audit;
DROP FUNCTION check_commission_configuration_actor();
DROP INDEX hsu_matrix_member_idx;
DROP INDEX registration_commission_effective_idx;
DROP INDEX ro_commission_effective_idx;
COMMIT;
