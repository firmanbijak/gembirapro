BEGIN;
-- Extend P02-C: rates, allocations and Matrix 5 remain the existing tables.
CREATE TABLE commission_config_audit (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 registration_config_id bigint UNIQUE REFERENCES registration_commission_configs(id) ON DELETE RESTRICT,
 ro_config_id bigint UNIQUE REFERENCES ro_commission_configs(id) ON DELETE RESTRICT,
 actor_member_id bigint NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
 reason text NOT NULL CHECK (btrim(reason)<>'' AND octet_length(reason)<=1000),
 configured_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK (num_nonnulls(registration_config_id,ro_config_id)=1)
);
CREATE INDEX registration_commission_effective_idx ON registration_commission_configs(package_id,created_at DESC,id DESC);
CREATE INDEX ro_commission_effective_idx ON ro_commission_configs(package_id,created_at DESC,id DESC);
CREATE UNIQUE INDEX hsu_matrix_member_idx ON hsu_matrix_positions(member_id);
CREATE TABLE member_closing_totals (
 member_id bigint PRIMARY KEY REFERENCES members(id) ON DELETE RESTRICT,
 valid_closings bigint NOT NULL DEFAULT 0 CHECK(valid_closings>=0)
);
CREATE TABLE commission_runs (
 order_id bigint PRIMARY KEY REFERENCES orders(id) ON DELETE RESTRICT,
 order_item_id bigint NOT NULL REFERENCES order_items(id) ON DELETE RESTRICT,
 source_ref text NOT NULL UNIQUE CHECK(btrim(source_ref)<>'' AND octet_length(source_ref)<=200),
 policy_ref text NOT NULL CHECK(btrim(policy_ref)<>'' AND octet_length(policy_ref)<=200),
 evidence_ref text NOT NULL CHECK(btrim(evidence_ref)<>'' AND octet_length(evidence_ref)<=200),
 recognized_at timestamptz NOT NULL,
 registration_config_id bigint REFERENCES registration_commission_configs(id) ON DELETE RESTRICT,
 ro_config_id bigint REFERENCES ro_commission_configs(id) ON DELETE RESTRICT,
 calculation_snapshot jsonb NOT NULL CHECK(jsonb_typeof(calculation_snapshot)='object'),
 allocation_snapshot jsonb NOT NULL CHECK(jsonb_typeof(allocation_snapshot)='array' AND jsonb_array_length(allocation_snapshot)<=12),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(num_nonnulls(registration_config_id,ro_config_id)=1)
);
CREATE TABLE commission_closings (
 registration_id bigint PRIMARY KEY REFERENCES registrations(id) ON DELETE RESTRICT,
 order_id bigint NOT NULL UNIQUE REFERENCES commission_runs(order_id) ON DELETE RESTRICT,
 member_id bigint NOT NULL UNIQUE REFERENCES members(id) ON DELETE RESTRICT,
 sponsor_id bigint NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
 ordinal bigint NOT NULL CHECK(ordinal>0),
 UNIQUE(sponsor_id,ordinal)
);
-- Old allocation history is retained as-is; new inserts require a recorded source.
ALTER TABLE commission_allocations ADD CONSTRAINT commission_allocation_run_fk FOREIGN KEY(order_id) REFERENCES commission_runs(order_id) ON DELETE RESTRICT NOT VALID;
CREATE FUNCTION check_commission_run() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE k text; p bigint; t timestamptz; BEGIN
 SELECT kind,package_id,created_at INTO k,p,t FROM orders WHERE id=NEW.order_id FOR SHARE;
 IF NOT EXISTS(SELECT 1 FROM order_items WHERE id=NEW.order_item_id AND order_id=NEW.order_id) THEN RAISE EXCEPTION 'Commission product line mismatch'; END IF;
 IF k NOT IN ('REGISTRATION','RO') OR NEW.recognized_at<t OR NEW.recognized_at>clock_timestamp() THEN RAISE EXCEPTION 'Commission requires recognized product sale'; END IF;
 IF k='REGISTRATION' THEN
  IF NEW.ro_config_id IS NOT NULL OR NOT EXISTS(SELECT 1 FROM registration_commission_configs WHERE id=NEW.registration_config_id AND package_id=p AND created_at<=t) THEN RAISE EXCEPTION 'Registration configuration mismatch'; END IF;
 ELSE
  IF NEW.registration_config_id IS NOT NULL OR NOT EXISTS(SELECT 1 FROM ro_commission_configs WHERE id=NEW.ro_config_id AND package_id=p AND created_at<=t) THEN RAISE EXCEPTION 'RO configuration mismatch'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER commission_run_source BEFORE INSERT ON commission_runs FOR EACH ROW EXECUTE FUNCTION check_commission_run();
CREATE FUNCTION check_commission_allocation_snapshot() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM commission_runs r WHERE r.order_id=NEW.order_id AND r.order_item_id=NEW.order_item_id
   AND r.registration_config_id IS NOT DISTINCT FROM NEW.registration_config_id AND r.ro_config_id IS NOT DISTINCT FROM NEW.ro_config_id
   AND r.allocation_snapshot @> jsonb_build_array(jsonb_build_object('kind',NEW.commission_kind,'generation',NEW.generation,
     'beneficiaryId',NEW.beneficiary_member_id::text,'amountIdr',NEW.amount_idr::text,'matrixPositionId',NEW.hsu_matrix_position_id::text))) THEN
   RAISE EXCEPTION 'Allocation differs from immutable calculation'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER commission_allocation_snapshot BEFORE INSERT ON commission_allocations FOR EACH ROW EXECUTE FUNCTION check_commission_allocation_snapshot();
CREATE FUNCTION check_commission_closing() RETURNS trigger LANGUAGE plpgsql AS $$ DECLARE previous bigint; BEGIN
 SELECT valid_closings INTO previous FROM member_closing_totals WHERE member_id=NEW.sponsor_id FOR UPDATE;
 IF previous IS NULL OR NEW.ordinal<>previous+1 THEN RAISE EXCEPTION 'Closing ordinal must be consecutive'; END IF;
 IF NOT EXISTS(SELECT 1 FROM registrations r JOIN members m ON m.id=r.member_id
   WHERE r.id=NEW.registration_id AND r.order_id=NEW.order_id AND r.member_id=NEW.member_id AND m.sponsor_id=NEW.sponsor_id) THEN RAISE EXCEPTION 'Closing registration mismatch'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER commission_closing_source BEFORE INSERT ON commission_closings FOR EACH ROW EXECUTE FUNCTION check_commission_closing();
CREATE FUNCTION protect_valid_closing_total() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Closing counter cannot be removed'; END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.valid_closings<>0 THEN RAISE EXCEPTION 'Closing counter must start empty'; END IF;
 ELSIF NEW.member_id<>OLD.member_id OR NEW.valid_closings<>OLD.valid_closings+1 OR NOT EXISTS(
  SELECT 1 FROM commission_closings WHERE sponsor_id=NEW.member_id AND ordinal=NEW.valid_closings) THEN RAISE EXCEPTION 'Closing counter requires matching immutable closing'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER valid_closing_total_guard BEFORE INSERT OR UPDATE OR DELETE ON member_closing_totals FOR EACH ROW EXECUTE FUNCTION protect_valid_closing_total();
CREATE FUNCTION check_closing_total_complete() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM member_closing_totals WHERE member_id=NEW.sponsor_id AND valid_closings>=NEW.ordinal) THEN RAISE EXCEPTION 'Closing counter not advanced'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER closing_total_complete AFTER INSERT ON commission_closings DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_closing_total_complete();
CREATE FUNCTION check_commission_configuration_actor() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 PERFORM 1 FROM verification_superadmins s JOIN members m ON m.id=s.member_id
   WHERE s.member_id=NEW.actor_member_id AND s.enabled AND m.status='Aktif' FOR SHARE OF s,m;
 IF NOT FOUND THEN RAISE EXCEPTION 'Commission configuration requires Superadmin'; END IF;
 NEW.configured_at:=clock_timestamp(); RETURN NEW;
END $$;
CREATE TRIGGER commission_configuration_actor BEFORE INSERT ON commission_config_audit FOR EACH ROW EXECUTE FUNCTION check_commission_configuration_actor();
CREATE FUNCTION protect_commission_source_history() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF TG_TABLE_NAME='orders' AND EXISTS(SELECT 1 FROM commission_runs WHERE order_id=OLD.id) THEN
   IF TG_OP='DELETE' OR ROW(NEW.member_id,NEW.package_id,NEW.kind,NEW.created_at) IS DISTINCT FROM ROW(OLD.member_id,OLD.package_id,OLD.kind,OLD.created_at) THEN RAISE EXCEPTION 'Recognized product order snapshot is immutable'; END IF;
 END IF;
 IF TG_TABLE_NAME='order_items' AND EXISTS(SELECT 1 FROM commission_runs WHERE order_item_id=OLD.id) THEN RAISE EXCEPTION 'Recognized product snapshot is immutable'; END IF;
 RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER commission_product_order_immutable BEFORE UPDATE OR DELETE ON orders FOR EACH ROW EXECUTE FUNCTION protect_commission_source_history();
CREATE TRIGGER commission_product_line_immutable BEFORE UPDATE OR DELETE ON order_items FOR EACH ROW EXECUTE FUNCTION protect_commission_source_history();
CREATE FUNCTION check_commission_run_complete() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF (SELECT count(*) FROM commission_allocations WHERE order_id=NEW.order_id)<>jsonb_array_length(NEW.allocation_snapshot) THEN RAISE EXCEPTION 'Incomplete commission run'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER commission_run_complete AFTER INSERT ON commission_runs DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_commission_run_complete();
DO $$ DECLARE n text; BEGIN
 FOREACH n IN ARRAY ARRAY['commission_config_audit','commission_runs','commission_closings'] LOOP
 EXECUTE format('CREATE TRIGGER immutable_commission_history BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION reject_p02c_history_change()',n);
 END LOOP;
END $$;
COMMIT;
