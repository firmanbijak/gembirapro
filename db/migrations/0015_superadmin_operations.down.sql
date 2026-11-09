BEGIN;
DO $$BEGIN
 IF EXISTS(SELECT 1 FROM superadmin_operations_audit) THEN RAISE EXCEPTION 'Rollback refuses to discard operations audit'; END IF;
END$$;
DROP TABLE superadmin_operations_audit;
DROP FUNCTION protect_superadmin_operations_audit();
COMMIT;
