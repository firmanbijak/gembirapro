BEGIN;
LOCK TABLE trusted_device_policy,trusted_devices,trusted_device_audit IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
    IF EXISTS(SELECT 1 FROM trusted_devices) OR EXISTS(SELECT 1 FROM trusted_device_audit)
        OR EXISTS(SELECT 1 FROM trusted_device_policy WHERE version<>1 OR enabled OR validity_days<>30) THEN
        RAISE EXCEPTION 'Trusted device rollback refused: device records or policy history contain data';
    END IF;
END;
$$;
DROP TABLE trusted_device_audit;
DROP TABLE trusted_devices;
DROP TABLE trusted_device_policy;
DROP FUNCTION audit_trusted_device();
DROP FUNCTION guard_trusted_device();
DROP FUNCTION audit_trusted_device_policy();
DROP FUNCTION guard_trusted_device_policy();
COMMIT;
