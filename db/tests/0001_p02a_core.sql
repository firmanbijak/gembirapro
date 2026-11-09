-- Run only against a fresh, disposable PostgreSQL database after 0001 up.
-- All test rows are rolled back; identity sequences may still advance.
BEGIN;

DO $$
DECLARE
    root_id bigint;
    child_id bigint;
    root_code text;
    code_1000 text;
BEGIN
    INSERT INTO members (status) VALUES ('Aktif')
        RETURNING id, member_code INTO root_id, root_code;
    IF root_code <> 'HP' || lpad(root_id::text, 3, '0') THEN
        RAISE EXCEPTION 'Wrong HP code for member %: %', root_id, root_code;
    END IF;

    INSERT INTO members (id, status) OVERRIDING SYSTEM VALUE
        VALUES (1000, 'Aktif') RETURNING member_code INTO code_1000;
    IF code_1000 <> 'HP1000' THEN
        RAISE EXCEPTION 'HP1000 format failed: %', code_1000;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'members'::regclass
          AND contype = 'u'
          AND pg_get_constraintdef(oid) LIKE '%member_code%'
    ) THEN
        RAISE EXCEPTION 'Unique member_code constraint is missing';
    END IF;

    INSERT INTO members (status, sponsor_id) VALUES ('Aktif', root_id)
        RETURNING id INTO child_id;

    BEGIN
        INSERT INTO members (id, status, sponsor_id) OVERRIDING SYSTEM VALUE
            VALUES (1001, 'Aktif', 1001);
        RAISE EXCEPTION 'Self-sponsor was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    BEGIN
        INSERT INTO members (status, sponsor_id) VALUES ('Aktif', 999999999);
        RAISE EXCEPTION 'Unknown sponsor was accepted';
    EXCEPTION WHEN foreign_key_violation THEN NULL;
    END;

    BEGIN
        UPDATE members SET sponsor_id = NULL WHERE id = child_id;
        RAISE EXCEPTION 'Direct sponsor correction was accepted';
    EXCEPTION WHEN raise_exception THEN
        IF SQLERRM <> 'Sponsor correction workflow is not available yet' THEN
            RAISE;
        END IF;
    END;

    INSERT INTO packages (kind, code, name)
        VALUES ('REGISTRATION', 'A', 'Registration A'),
               ('RO', 'A', 'Repeat A');

    BEGIN
        INSERT INTO packages (kind, code, name)
            VALUES ('RO', 'A', 'Duplicate Repeat A');
        RAISE EXCEPTION 'Duplicate package code was accepted';
    EXCEPTION WHEN unique_violation THEN NULL;
    END;

    BEGIN
        INSERT INTO packages (kind, code, name)
            VALUES ('OTHER', 'X', 'Invalid kind');
        RAISE EXCEPTION 'Invalid package kind was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    IF NOT EXISTS (
        SELECT 1 FROM pg_indexes
        WHERE schemaname = current_schema()
          AND tablename = 'members'
          AND indexname = 'members_sponsor_id_id_idx'
    ) OR NOT EXISTS (
        SELECT 1 FROM pg_indexes
        WHERE schemaname = current_schema()
          AND tablename = 'sponsor_changes'
          AND indexname = 'sponsor_changes_member_time_idx'
    ) OR NOT EXISTS (
        SELECT 1 FROM pg_indexes
        WHERE schemaname = current_schema()
          AND tablename = 'packages'
          AND indexname = 'packages_kind_active_id_idx'
    ) THEN
        RAISE EXCEPTION 'P02-A index is missing';
    END IF;
END;
$$;

ROLLBACK;
