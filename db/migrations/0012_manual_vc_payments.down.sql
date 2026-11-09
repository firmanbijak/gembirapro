BEGIN;
DO $$BEGIN
    IF EXISTS(SELECT 1 FROM company_bank_accounts) OR EXISTS(SELECT 1 FROM manual_vc_orders)
        OR EXISTS(SELECT 1 FROM manual_vc_submissions) OR EXISTS(SELECT 1 FROM manual_vc_decisions)
        OR EXISTS(SELECT 1 FROM manual_vc_audit) OR EXISTS(SELECT 1 FROM transaction_notifications) THEN
        RAISE EXCEPTION 'Manual payment rollback refused: configuration or evidence exists';
    END IF;
END$$;
DROP TRIGGER manual_vc_complete ON orders;
DROP TRIGGER manual_vc_complete ON payments;
DROP TABLE transaction_notifications;
DROP TABLE manual_vc_audit;
DROP TABLE manual_vc_decisions;
DROP TABLE manual_vc_submissions;
DROP TABLE manual_vc_orders;
DROP TABLE company_bank_accounts;
DROP FUNCTION check_manual_vc_complete();
DROP FUNCTION guard_manual_vc_order();
DROP FUNCTION stamp_manual_vc_history();
DROP FUNCTION immutable_manual_vc_history();
COMMIT;
