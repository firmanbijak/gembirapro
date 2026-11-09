BEGIN;
DO $$BEGIN IF EXISTS(SELECT 1 FROM member_identity_records) OR EXISTS(SELECT 1 FROM member_identity_audit) THEN RAISE EXCEPTION 'Identity history exists; rollback refused'; END IF; END$$;
DROP TRIGGER member_identity_recorded ON member_identity_records;
DROP FUNCTION audit_member_identity();
DROP TABLE member_identity_audit;
DROP TABLE member_identity_records;
DROP FUNCTION guard_member_identity();
COMMIT;
