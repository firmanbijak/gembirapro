BEGIN;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM crm_reminder_settings) OR EXISTS(SELECT 1 FROM crm_reminder_preferences) OR EXISTS(SELECT 1 FROM crm_reminder_deliveries)
 THEN RAISE EXCEPTION 'Rollback refused: smart reminder settings/consent/delivery history exists'; END IF;
END $$;
DROP TABLE crm_reminder_audit;
DROP TABLE crm_reminder_deliveries;
DROP TABLE crm_reminder_preferences;
DROP TABLE crm_reminder_settings;
DROP FUNCTION guard_crm_reminder_settings();
DROP FUNCTION guard_crm_reminder_preference();
DROP FUNCTION guard_crm_reminder_delivery();
COMMIT;
