BEGIN;

-- No official wording, product mappings, sponsor or business rule is seeded.
CREATE TABLE registration_consent_documents (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  version text NOT NULL UNIQUE CHECK (btrim(version)<>'' AND octet_length(version)<=100),
  body text NOT NULL CHECK (btrim(body)<>'' AND octet_length(body)<=65536),
  privacy_version text NOT NULL CHECK (btrim(privacy_version)<>'' AND octet_length(privacy_version)<=100),
  privacy_body text NOT NULL CHECK (btrim(privacy_body)<>'' AND octet_length(privacy_body)<=65536),
  source_ref text NOT NULL CHECK (btrim(source_ref)<>'' AND octet_length(source_ref)<=1000),
  created_by bigint NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE registration_settings (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  consent_document_id bigint NOT NULL REFERENCES registration_consent_documents(id) ON DELETE RESTRICT,
  default_sponsor_id bigint REFERENCES members(id) ON DELETE RESTRICT,
  payment_rule text NOT NULL CHECK (payment_rule IN ('UNDECIDED','PAID_VC_PACKAGE','SEPARATE_PACKAGE_EVIDENCE')),
  enabled boolean NOT NULL,
  configured_by bigint NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  reason text NOT NULL CHECK (btrim(reason)<>'' AND octet_length(reason)<=1000),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE registration_package_groups (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  package_id bigint NOT NULL REFERENCES packages(id) ON DELETE RESTRICT,
  purchase_group_id bigint NOT NULL REFERENCES voucher_purchase_groups(id) ON DELETE RESTRICT,
  value_group_ref text NOT NULL CHECK (btrim(value_group_ref)<>'' AND octet_length(value_group_ref)<=100),
  enabled boolean NOT NULL,
  configured_by bigint NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  reason text NOT NULL CHECK (btrim(reason)<>'' AND octet_length(reason)<=1000),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX registration_package_groups_latest_idx ON registration_package_groups(package_id,value_group_ref,id DESC);
CREATE TABLE registration_configuration_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_member_id bigint NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  document_id bigint REFERENCES registration_consent_documents(id) ON DELETE RESTRICT,
  settings_id bigint REFERENCES registration_settings(id) ON DELETE RESTRICT,
  mapping_id bigint REFERENCES registration_package_groups(id) ON DELETE RESTRICT,
  reason text NOT NULL CHECK (btrim(reason)<>'' AND octet_length(reason)<=1000),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (num_nonnulls(document_id,settings_id,mapping_id)=1)
);
CREATE INDEX registration_configuration_audit_actor_idx ON registration_configuration_audit(actor_member_id,id DESC);

CREATE TABLE registration_voucher_grants (
  id uuid PRIMARY KEY,
  voucher_id bigint NOT NULL REFERENCES vouchers(id) ON DELETE RESTRICT,
  owner_member_id bigint NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  ownership_transfer_id bigint REFERENCES voucher_transfer_batches(id) ON DELETE RESTRICT,
  token_hash bytea NOT NULL UNIQUE CHECK (octet_length(token_hash)=32),
  recipient_email_hash bytea NOT NULL CHECK (octet_length(recipient_email_hash)=32),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  consumed_registration_id bigint UNIQUE REFERENCES registrations(id) ON DELETE RESTRICT,
  CHECK (expires_at>created_at),
  CHECK (revoked_at IS NULL OR consumed_registration_id IS NULL)
);
CREATE UNIQUE INDEX registration_voucher_grants_pending_idx ON registration_voucher_grants(voucher_id)
  WHERE revoked_at IS NULL AND consumed_registration_id IS NULL;
CREATE INDEX registration_voucher_grants_owner_idx ON registration_voucher_grants(owner_member_id,created_at DESC,id);
CREATE TABLE registration_voucher_grant_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  grant_id uuid NOT NULL REFERENCES registration_voucher_grants(id) ON DELETE RESTRICT,
  event text NOT NULL CHECK (event IN ('CREATED','REVOKED','CONSUMED')),
  actor_ref text NOT NULL CHECK (btrim(actor_ref)<>'' AND octet_length(actor_ref)<=200),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX registration_voucher_grant_audit_grant_idx ON registration_voucher_grant_audit(grant_id,id);

CREATE FUNCTION protect_registration_configuration() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Registration configuration and audit history is immutable'; END;
$$;
DO $$DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['registration_consent_documents','registration_settings','registration_package_groups',
    'registration_configuration_audit','registration_voucher_grant_audit'] LOOP
    EXECUTE format('CREATE TRIGGER registration_history_immutable BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION protect_registration_configuration()',t);
  END LOOP;
END$$;
CREATE FUNCTION guard_registration_voucher_grant() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Voucher authorization history cannot be deleted'; END IF;
  IF TG_OP='INSERT' THEN
    NEW.created_at:=clock_timestamp(); NEW.revoked_at:=NULL; NEW.consumed_registration_id:=NULL;
  ELSE
    IF ROW(NEW.id,NEW.voucher_id,NEW.owner_member_id,NEW.ownership_transfer_id,NEW.token_hash,NEW.recipient_email_hash,NEW.created_at,NEW.expires_at)
      IS DISTINCT FROM ROW(OLD.id,OLD.voucher_id,OLD.owner_member_id,OLD.ownership_transfer_id,OLD.token_hash,OLD.recipient_email_hash,OLD.created_at,OLD.expires_at)
      OR OLD.revoked_at IS NOT NULL OR OLD.consumed_registration_id IS NOT NULL
      OR num_nonnulls(NEW.revoked_at,NEW.consumed_registration_id)<>1 THEN
      RAISE EXCEPTION 'Invalid voucher authorization transition';
    END IF;
    IF NEW.revoked_at IS NOT NULL THEN NEW.revoked_at:=clock_timestamp(); END IF;
    IF NEW.consumed_registration_id IS NOT NULL AND NOT EXISTS(
      SELECT 1 FROM registrations r JOIN voucher_redemptions v ON v.registration_id=r.id
      WHERE r.id=NEW.consumed_registration_id AND r.voucher_id=NEW.voucher_id AND v.owner_member_id=NEW.owner_member_id
    ) THEN RAISE EXCEPTION 'Voucher authorization must match redemption'; END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER registration_voucher_grant_guard BEFORE INSERT OR UPDATE OR DELETE ON registration_voucher_grants
  FOR EACH ROW EXECUTE FUNCTION guard_registration_voucher_grant();

COMMIT;
