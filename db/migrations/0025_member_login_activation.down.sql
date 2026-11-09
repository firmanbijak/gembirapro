BEGIN;
LOCK TABLE login_activations,login_activation_audit,login_credentials IN ACCESS EXCLUSIVE MODE;
DO $$BEGIN
 IF EXISTS(SELECT 1 FROM login_activations) OR EXISTS(SELECT 1 FROM login_activation_audit)
  OR EXISTS(SELECT 1 FROM login_credentials WHERE password_hash IS NULL) THEN
  RAISE EXCEPTION 'Activation rollback refused: pending accounts or history exist';
 END IF;
END $$;
DROP TABLE login_activation_audit;
DROP TABLE login_activations;
DROP FUNCTION guard_login_activation();
ALTER TABLE login_credentials DROP CONSTRAINT pending_login_password_check;
ALTER TABLE login_credentials ALTER COLUMN password_hash SET NOT NULL;
COMMIT;
