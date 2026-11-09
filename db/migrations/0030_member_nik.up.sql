BEGIN;
CREATE TABLE member_identity_records (
 member_id bigint PRIMARY KEY REFERENCES members(id) ON DELETE RESTRICT,
 nik_hash bytea NOT NULL UNIQUE CHECK(octet_length(nik_hash)=32),
 nik_ciphertext bytea NOT NULL CHECK(octet_length(nik_ciphertext)=44),
 nik_last4 text NOT NULL CHECK(nik_last4 ~ '^[0-9]{4}$'),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE member_identity_audit (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 member_id bigint NOT NULL REFERENCES member_identity_records(member_id) ON DELETE RESTRICT,
 event text NOT NULL CHECK(event='NIK_RECORDED'),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE FUNCTION guard_member_identity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Identity correction requires an approved procedure'; END IF;
 IF TG_TABLE_NAME='member_identity_records' AND NOT EXISTS(SELECT 1 FROM members WHERE id=NEW.member_id AND status='Aktif')
 THEN RAISE EXCEPTION 'Active account required'; END IF;
 NEW.recorded_at:=clock_timestamp(); RETURN NEW;
END $$;
CREATE TRIGGER member_identity_guard BEFORE INSERT OR UPDATE OR DELETE ON member_identity_records FOR EACH ROW EXECUTE FUNCTION guard_member_identity();
CREATE TRIGGER member_identity_audit_guard BEFORE INSERT OR UPDATE OR DELETE ON member_identity_audit FOR EACH ROW EXECUTE FUNCTION guard_member_identity();
CREATE FUNCTION audit_member_identity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN INSERT INTO member_identity_audit(member_id,event) VALUES(NEW.member_id,'NIK_RECORDED'); RETURN NEW; END $$;
CREATE TRIGGER member_identity_recorded AFTER INSERT ON member_identity_records FOR EACH ROW EXECUTE FUNCTION audit_member_identity();
COMMIT;
