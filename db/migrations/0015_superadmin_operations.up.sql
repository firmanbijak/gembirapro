BEGIN;
CREATE TABLE superadmin_operations_audit (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 actor_member_id bigint NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
 entity_type text NOT NULL CHECK(entity_type IN ('PACKAGE','SHIPMENT')),
 entity_id bigint NOT NULL CHECK(entity_id>0),
 action text NOT NULL CHECK(action IN ('PACKAGE_CREATED','PACKAGE_UPDATED','SHIPMENT_ADVANCED')),
 before_snapshot jsonb,
 after_snapshot jsonb NOT NULL,
 reason text NOT NULL CHECK(btrim(reason)<>'' AND octet_length(reason)<=1000),
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX superadmin_operations_entity_idx ON superadmin_operations_audit(entity_type,entity_id,id DESC);
CREATE INDEX superadmin_operations_actor_idx ON superadmin_operations_audit(actor_member_id,id DESC);
CREATE FUNCTION protect_superadmin_operations_audit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Operations audit is immutable'; END IF;
 NEW.occurred_at:=clock_timestamp();RETURN NEW;
END;$$;
CREATE TRIGGER superadmin_operations_audit_guard BEFORE INSERT OR UPDATE OR DELETE ON superadmin_operations_audit
 FOR EACH ROW EXECUTE FUNCTION protect_superadmin_operations_audit();
COMMIT;
