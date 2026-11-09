BEGIN;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM registration_requests) THEN
        RAISE EXCEPTION 'P03-B rollback refused: registration requests contain data';
    END IF;
END;
$$;

DROP TABLE registration_requests;

COMMIT;
