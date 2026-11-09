BEGIN;

-- Reference data is imported separately from pinned, licensed local snapshots.
-- No legacy voucher, address, member or shipment is inferred/backfilled.
CREATE TABLE indonesia_address_regions (
 code text PRIMARY KEY CHECK(code ~ '^[0-9]{2}\.[0-9]{2}\.[0-9]{2}\.[0-9]{4}$'),
 village text NOT NULL CHECK(btrim(village)<>''),
 district_code text NOT NULL CHECK(district_code=left(code,8)), district text NOT NULL CHECK(btrim(district)<>''),
 regency_code text NOT NULL CHECK(regency_code=left(code,5)), regency text NOT NULL CHECK(btrim(regency)<>''),
 province_code text NOT NULL CHECK(province_code=left(code,2)), province text NOT NULL CHECK(btrim(province)<>''),
 postal_codes text[] NOT NULL CHECK(cardinality(postal_codes)>0 AND array_to_string(postal_codes,',') ~ '^[1-9][0-9]{4}(,[1-9][0-9]{4})*$'),
 source_sha256 text NOT NULL CHECK(source_sha256 ~ '^[a-f0-9]{64}$'),
 search_vector tsvector GENERATED ALWAYS AS (to_tsvector('simple',village||' '||district||' '||regency||' '||province)) STORED
);
CREATE INDEX indonesia_address_search_idx ON indonesia_address_regions USING gin(search_vector);
CREATE INDEX indonesia_address_postal_idx ON indonesia_address_regions USING gin(postal_codes);

CREATE FUNCTION valid_indonesia_address(d jsonb) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
 SELECT coalesce(jsonb_typeof(d)='object'
  AND (SELECT count(*)=13 FROM jsonb_object_keys(d))
  AND d ?& ARRAY['street','houseNumber','rt','rw','village','district','regency','province','postalCode','regionCode','districtCode','regencyCode','provinceCode']
  AND NOT EXISTS(SELECT 1 FROM jsonb_each(d) e WHERE e.key NOT IN ('regionCode','districtCode','regencyCode','provinceCode') AND jsonb_typeof(e.value)<>'string')
  AND NOT EXISTS(SELECT 1 FROM jsonb_each(d) e WHERE e.key IN ('regionCode','districtCode','regencyCode','provinceCode') AND jsonb_typeof(e.value) NOT IN ('string','null'))
  AND length(btrim(d->>'street')) BETWEEN 1 AND 1000
  AND length(d->>'houseNumber')<=200 AND d->>'rt' ~ '^([0-9]{1,3})?$' AND d->>'rw' ~ '^([0-9]{1,3})?$'
  AND length(btrim(d->>'village')) BETWEEN 1 AND 200 AND length(btrim(d->>'district')) BETWEEN 1 AND 200
  AND length(btrim(d->>'regency')) BETWEEN 1 AND 200 AND length(btrim(d->>'province')) BETWEEN 1 AND 200
  AND d->>'postalCode' ~ '^[1-9][0-9]{4}$'
  AND ((d->'regionCode'='null'::jsonb AND d->'districtCode'='null'::jsonb AND d->'regencyCode'='null'::jsonb AND d->'provinceCode'='null'::jsonb)
   OR (jsonb_typeof(d->'regionCode')='string' AND d->>'regionCode' ~ '^[0-9]{2}\.[0-9]{2}\.[0-9]{2}\.[0-9]{4}$'
    AND d->>'districtCode'=left(d->>'regionCode',8) AND d->>'regencyCode'=left(d->>'regionCode',5) AND d->>'provinceCode'=left(d->>'regionCode',2))),false)
$$;
CREATE FUNCTION check_indonesia_address() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE d jsonb; r indonesia_address_regions%ROWTYPE;
BEGIN
 d:=CASE WHEN TG_TABLE_NAME='member_addresses' THEN to_jsonb(NEW)->'address_details' ELSE to_jsonb(NEW)->'recipient_address_details' END;
 IF TG_TABLE_NAME='order_shipments' AND TG_OP='UPDATE' AND (to_jsonb(NEW)->'recipient_address_details') IS DISTINCT FROM (to_jsonb(OLD)->'recipient_address_details')
  THEN RAISE EXCEPTION 'Shipping address snapshot is immutable'; END IF;
 IF d='null'::jsonb THEN d:=NULL; END IF;
 IF d IS NULL THEN RETURN NEW; END IF;
 IF NOT valid_indonesia_address(d) THEN RAISE EXCEPTION 'Invalid address details'; END IF;
 IF d->>'regionCode' IS NOT NULL THEN
  SELECT * INTO r FROM indonesia_address_regions WHERE code=d->>'regionCode';
  IF NOT FOUND OR ROW(r.village,r.district,r.regency,r.province) IS DISTINCT FROM
    ROW(d->>'village',d->>'district',d->>'regency',d->>'province') OR NOT ((d->>'postalCode')=ANY(r.postal_codes))
   THEN RAISE EXCEPTION 'Address hierarchy mismatch'; END IF;
 END IF;
 RETURN NEW;
END;$$;

CREATE TABLE member_addresses (
 member_id bigint PRIMARY KEY REFERENCES members(id) ON DELETE RESTRICT,
 recipient_name text NOT NULL CHECK(length(btrim(recipient_name)) BETWEEN 1 AND 200),
 recipient_phone text NOT NULL CHECK(length(btrim(recipient_phone)) BETWEEN 1 AND 100),
 address_details jsonb NOT NULL CHECK(valid_indonesia_address(address_details)),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TRIGGER member_addresses_validation BEFORE INSERT OR UPDATE ON member_addresses FOR EACH ROW EXECUTE FUNCTION check_indonesia_address();
ALTER TABLE order_shipments ADD COLUMN recipient_address_details jsonb CHECK(recipient_address_details IS NULL OR valid_indonesia_address(recipient_address_details));
CREATE TRIGGER order_shipments_address_validation BEFORE INSERT OR UPDATE ON order_shipments FOR EACH ROW EXECUTE FUNCTION check_indonesia_address();

CREATE FUNCTION ensure_registration_shipment(p_order_id bigint,p_voucher_id bigint,p_name text,p_phone text,p_address text,p_actor_ref text,p_details jsonb)
 RETURNS TABLE(order_id bigint,replayed boolean) LANGUAGE plpgsql AS $$
DECLARE source_order orders%ROWTYPE; existing order_shipments%ROWTYPE;
BEGIN
 IF p_details IS NULL OR NOT valid_indonesia_address(p_details) OR p_actor_ref IS NULL OR btrim(p_actor_ref)=''
  THEN RAISE EXCEPTION 'Valid shipping details and actor required'; END IF;
 SELECT * INTO source_order FROM orders o WHERE o.id=p_order_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Registration order unavailable'; END IF;
 SELECT * INTO existing FROM order_shipments s WHERE s.order_id=p_order_id;
 IF FOUND THEN
  IF ROW(existing.voucher_id,existing.recipient_name,existing.recipient_phone,existing.recipient_address_snapshot,existing.recipient_address_details)
   IS DISTINCT FROM ROW(p_voucher_id,p_name,p_phone,p_address,p_details) THEN RAISE EXCEPTION 'Shipping idempotency conflict'; END IF;
  RETURN QUERY SELECT existing.order_id,true; RETURN;
 END IF;
 INSERT INTO order_shipments(order_id,voucher_id,recipient_member_id,package_id,recipient_name,recipient_phone,recipient_address_snapshot,changed_by_ref,recipient_address_details)
  VALUES(p_order_id,p_voucher_id,source_order.member_id,source_order.package_id,p_name,p_phone,p_address,p_actor_ref,p_details);
 RETURN QUERY SELECT p_order_id,false;
END;$$;
REVOKE ALL ON FUNCTION ensure_registration_shipment(bigint,bigint,text,text,text,text,jsonb) FROM PUBLIC;

ALTER TABLE voucher_redemptions ADD COLUMN redeem_authority text CHECK(redeem_authority IS NULL OR redeem_authority='SECRET_CODE'),
 ADD COLUMN requested_by_member_id bigint REFERENCES members(id) ON DELETE RESTRICT,
 ADD COLUMN sponsor_member_id bigint REFERENCES members(id) ON DELETE RESTRICT;
CREATE FUNCTION check_direct_redemption_audit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.redeem_authority='SECRET_CODE' THEN
  IF NEW.sponsor_member_id IS NULL OR NOT EXISTS(SELECT 1 FROM members WHERE id=NEW.redeemed_by_member_id AND sponsor_id=NEW.sponsor_member_id)
   THEN RAISE EXCEPTION 'Direct redemption sponsor snapshot mismatch'; END IF;
  IF NEW.requested_by_member_id IS NOT NULL THEN
   PERFORM id FROM members WHERE id=NEW.requested_by_member_id AND status='Aktif' FOR SHARE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Active registration actor required'; END IF;
  END IF;
 END IF;
 RETURN NEW;
END;$$;
CREATE TRIGGER voucher_redemptions_direct_audit BEFORE INSERT ON voucher_redemptions FOR EACH ROW EXECUTE FUNCTION check_direct_redemption_audit();
CREATE FUNCTION require_direct_redemption_address() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.redeem_authority='SECRET_CODE' AND NOT EXISTS(
  SELECT 1 FROM order_shipments s JOIN member_addresses a ON a.member_id=s.recipient_member_id
  WHERE s.voucher_id=NEW.voucher_id AND s.recipient_address_details IS NOT NULL)
 THEN RAISE EXCEPTION 'Direct redemption requires registration address and shipping snapshot'; END IF;
 RETURN NULL;
END;$$;
CREATE CONSTRAINT TRIGGER voucher_redemptions_require_address AFTER INSERT ON voucher_redemptions
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION require_direct_redemption_address();
COMMIT;
