BEGIN;

CREATE TABLE members (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    member_code text GENERATED ALWAYS AS (
        'HP' || CASE
            WHEN id < 1000 THEN lpad(id::text, 3, '0')
            ELSE id::text
        END
    ) STORED UNIQUE,
    sponsor_id bigint REFERENCES members (id) ON DELETE RESTRICT,
    status text NOT NULL CHECK (btrim(status) <> ''),
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT members_id_positive CHECK (id > 0),
    CONSTRAINT members_sponsor_not_self CHECK (sponsor_id IS NULL OR sponsor_id <> id)
);

-- One indexed parent relation; no separate placement tree.
CREATE INDEX members_sponsor_id_id_idx ON members (sponsor_id, id)
    WHERE sponsor_id IS NOT NULL;

CREATE TABLE sponsor_changes (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    member_id bigint NOT NULL REFERENCES members (id) ON DELETE RESTRICT,
    old_sponsor_id bigint REFERENCES members (id) ON DELETE RESTRICT,
    new_sponsor_id bigint REFERENCES members (id) ON DELETE RESTRICT,
    actor_ref text NOT NULL CHECK (btrim(actor_ref) <> ''),
    reason text NOT NULL CHECK (btrim(reason) <> ''),
    evidence_ref text NOT NULL CHECK (btrim(evidence_ref) <> ''),
    changed_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT sponsor_changes_changed CHECK (old_sponsor_id IS DISTINCT FROM new_sponsor_id),
    CONSTRAINT sponsor_changes_not_self CHECK (
        new_sponsor_id IS NULL OR new_sponsor_id <> member_id
    )
);

CREATE INDEX sponsor_changes_member_time_idx
    ON sponsor_changes (member_id, changed_at DESC, id DESC);

-- Corrections require the future approved admin workflow with cycle/impact checks.
-- Until then, direct sponsor changes are rejected instead of silently losing audit.
CREATE FUNCTION reject_direct_sponsor_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.sponsor_id IS DISTINCT FROM OLD.sponsor_id THEN
        RAISE EXCEPTION 'Sponsor correction workflow is not available yet';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER members_sponsor_change_guard
BEFORE UPDATE OF sponsor_id ON members
FOR EACH ROW EXECUTE FUNCTION reject_direct_sponsor_change();

CREATE TABLE packages (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    kind text NOT NULL CHECK (kind IN ('REGISTRATION', 'RO')),
    code text NOT NULL CHECK (btrim(code) <> ''),
    name text NOT NULL CHECK (btrim(name) <> ''),
    is_active boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT packages_kind_code_unique UNIQUE (kind, code)
);

CREATE INDEX packages_kind_active_id_idx ON packages (kind, id)
    WHERE is_active;

COMMIT;
