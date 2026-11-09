BEGIN;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM commission_plan_drafts) OR EXISTS(SELECT 1 FROM commission_plan_approvals) THEN RAISE EXCEPTION 'Rollback refused: draft/approval audit exists'; END IF;
END $$;
DROP TABLE commission_plan_approvals;
DROP FUNCTION guard_commission_plan_approval();
DROP TABLE commission_plan_drafts;
DROP FUNCTION guard_commission_plan_draft();
COMMIT;
