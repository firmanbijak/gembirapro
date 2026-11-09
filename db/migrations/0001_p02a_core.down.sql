BEGIN;

-- Rollback is allowed only before these tables contain business data.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM sponsor_changes)
       OR EXISTS (SELECT 1 FROM members)
       OR EXISTS (SELECT 1 FROM packages) THEN
        RAISE EXCEPTION 'P02-A rollback refused: tables contain data';
    END IF;
END;
$$;

DROP TABLE packages;
DROP TRIGGER members_sponsor_change_guard ON members;
DROP FUNCTION reject_direct_sponsor_change();
DROP TABLE sponsor_changes;
DROP TABLE members;

COMMIT;
