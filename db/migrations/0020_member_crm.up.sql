BEGIN;

-- Reuse the OTP service with a separate purpose: CRM proofs cannot activate members.
ALTER TABLE verification_processes DROP CONSTRAINT verification_processes_purpose_check;
ALTER TABLE verification_processes ADD CONSTRAINT verification_processes_purpose_check
  CHECK (purpose IN ('registration','login_mfa','crm_capture'));

CREATE TABLE crm_leads (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  owner_member_id bigint NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  source text NOT NULL CHECK (source IN ('MANUAL','REFERRAL')),
  name text NOT NULL CHECK (octet_length(btrim(name)) BETWEEN 1 AND 200),
  email text NOT NULL CHECK (octet_length(email) BETWEEN 3 AND 254),
  email_hash bytea NOT NULL CHECK (octet_length(email_hash)=32),
  stage text NOT NULL DEFAULT 'PROSPECT' CHECK (stage IN ('PROSPECT','CONTACTED','FOLLOW_UP','INTERESTED','REGISTERED')),
  registration_id bigint UNIQUE REFERENCES registrations(id) ON DELETE RESTRICT,
  version integer NOT NULL DEFAULT 1 CHECK (version>0),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(owner_member_id,email_hash), UNIQUE(id,owner_member_id),
  CHECK ((stage='REGISTERED')=(registration_id IS NOT NULL))
);
CREATE INDEX crm_leads_owner_page_idx ON crm_leads(owner_member_id,id DESC);
CREATE INDEX crm_leads_owner_stage_idx ON crm_leads(owner_member_id,stage,id DESC);

CREATE TABLE crm_activities (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  lead_id bigint NOT NULL,
  owner_member_id bigint NOT NULL,
  kind text NOT NULL CHECK (kind IN ('CREATED','STAGE_CHANGED','NOTE','FOLLOWUP_SCHEDULED','FOLLOWUP_DONE','FOLLOWUP_CANCELLED','REQUESTED_CONTACT','REGISTERED')),
  note text NOT NULL DEFAULT '' CHECK (octet_length(note)<=2000),
  from_stage text, to_stage text,
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY(lead_id,owner_member_id) REFERENCES crm_leads(id,owner_member_id) ON DELETE RESTRICT
);
CREATE INDEX crm_activities_lead_idx ON crm_activities(lead_id,id DESC);
CREATE INDEX crm_activities_owner_idx ON crm_activities(owner_member_id,id DESC);

CREATE TABLE crm_followups (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  lead_id bigint NOT NULL,
  owner_member_id bigint NOT NULL,
  title text NOT NULL CHECK (octet_length(btrim(title)) BETWEEN 1 AND 200),
  due_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','DONE','CANCELLED')),
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY(lead_id,owner_member_id) REFERENCES crm_leads(id,owner_member_id) ON DELETE RESTRICT,
  CHECK ((status='PENDING')=(completed_at IS NULL))
);
CREATE INDEX crm_followups_due_idx ON crm_followups(owner_member_id,due_at,id) WHERE status='PENDING';
CREATE INDEX crm_followups_lead_idx ON crm_followups(lead_id,id DESC);

CREATE TABLE crm_message_templates (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  owner_member_id bigint NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  kind text NOT NULL CHECK (kind IN ('SHARING','EDUCATION','NURTURING')),
  title text NOT NULL CHECK (octet_length(btrim(title)) BETWEEN 1 AND 200),
  body text NOT NULL CHECK (octet_length(btrim(body)) BETWEEN 1 AND 4000),
  version integer NOT NULL CHECK(version>0),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(owner_member_id,kind,version)
);

CREATE TABLE crm_requests (
  owner_member_id bigint NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  idempotency_key uuid NOT NULL,
  request_hash bytea NOT NULL CHECK (octet_length(request_hash)=32),
  result jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(owner_member_id,idempotency_key)
);

CREATE TABLE crm_capture_receipts (
  process_id uuid PRIMARY KEY REFERENCES verification_processes(id) ON DELETE RESTRICT,
  proof_id uuid NOT NULL UNIQUE,
  lead_id bigint NOT NULL REFERENCES crm_leads(id) ON DELETE RESTRICT,
  privacy_document_id bigint NOT NULL REFERENCES registration_consent_documents(id) ON DELETE RESTRICT,
  privacy_version text NOT NULL,
  privacy_sha256 text NOT NULL CHECK (privacy_sha256~'^[a-f0-9]{64}$'),
  consent_record_id uuid NOT NULL UNIQUE REFERENCES consent_records(id) ON DELETE RESTRICT,
  purpose text NOT NULL DEFAULT 'REQUEST_CONTACT' CHECK (purpose='REQUEST_CONTACT'),
  requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY(proof_id,process_id) REFERENCES candidate_verification_proofs(id,process_id) ON DELETE RESTRICT
);
CREATE INDEX crm_capture_lead_idx ON crm_capture_receipts(lead_id);

-- Conversion uses verified Email and the actual final sponsor, not a supplied lead ID.
CREATE FUNCTION crm_registration_matches(lead bigint, registration bigint) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS(SELECT 1 FROM crm_leads l JOIN members m ON m.sponsor_id=l.owner_member_id
    JOIN registrations r ON r.member_id=m.id AND r.id=registration
    JOIN registration_verifications rv ON rv.registration_id=r.id
    JOIN verification_processes p ON p.id=rv.process_id AND p.purpose='registration' AND p.email_hash=l.email_hash
    JOIN candidate_verification_proofs proof ON proof.id=rv.proof_id
    LEFT JOIN manual_verification_requests manual ON manual.id=proof.manual_request_id
    JOIN vouchers v ON v.id=r.voucher_id AND v.payment_confirmed_at IS NOT NULL
    JOIN voucher_redemptions redeem ON redeem.registration_id=r.id AND redeem.voucher_id=v.id
    JOIN orders o ON o.id=r.order_id AND o.member_id=m.id AND o.kind='REGISTRATION'
    JOIN order_shipments shipment ON shipment.order_id=o.id AND shipment.voucher_id=v.id
    JOIN registration_consents consent ON consent.registration_id=r.id
    WHERE l.id=lead AND m.status='Aktif'
      AND (proof.method='EMAIL_OTP' OR proof.method='MANUAL' AND manual.channel='email' AND manual.status='Approved'));
$$;
CREATE FUNCTION guard_crm_lead() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'CRM history cannot be deleted'; END IF;
  IF TG_OP='INSERT' THEN
    IF NEW.stage<>'PROSPECT' OR NEW.registration_id IS NOT NULL THEN RAISE EXCEPTION 'Lead must start as prospect'; END IF;
    IF NOT EXISTS(SELECT 1 FROM members WHERE id=NEW.owner_member_id AND status='Aktif' FOR SHARE)
      THEN RAISE EXCEPTION 'Active CRM owner required'; END IF;
    NEW.version:=1; NEW.created_at:=clock_timestamp();
  ELSE
    IF ROW(NEW.id,NEW.owner_member_id,NEW.source,NEW.name,NEW.email,NEW.email_hash,NEW.created_at)
      IS DISTINCT FROM ROW(OLD.id,OLD.owner_member_id,OLD.source,OLD.name,OLD.email,OLD.email_hash,OLD.created_at)
      OR OLD.stage='REGISTERED' THEN RAISE EXCEPTION 'CRM identity and registered history are immutable'; END IF;
    IF NEW.stage='REGISTERED' AND NOT crm_registration_matches(OLD.id,NEW.registration_id)
      THEN RAISE EXCEPTION 'Verified registration required'; END IF;
    NEW.version:=OLD.version+1;
  END IF;
  NEW.updated_at:=clock_timestamp(); RETURN NEW;
END $$;
CREATE TRIGGER crm_lead_guard BEFORE INSERT OR UPDATE OR DELETE ON crm_leads FOR EACH ROW EXECUTE FUNCTION guard_crm_lead();

CREATE FUNCTION audit_crm_lead() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  IF TG_OP='INSERT' THEN
    INSERT INTO crm_activities(lead_id,owner_member_id,kind,to_stage) VALUES(NEW.id,NEW.owner_member_id,'CREATED',NEW.stage);
  ELSIF NEW.stage IS DISTINCT FROM OLD.stage THEN
    INSERT INTO crm_activities(lead_id,owner_member_id,kind,from_stage,to_stage)
      VALUES(NEW.id,NEW.owner_member_id,CASE WHEN NEW.stage='REGISTERED' THEN 'REGISTERED' ELSE 'STAGE_CHANGED' END,OLD.stage,NEW.stage);
    IF NEW.stage='REGISTERED' THEN UPDATE crm_followups SET status='CANCELLED' WHERE lead_id=NEW.id AND status='PENDING'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER crm_lead_audit AFTER INSERT OR UPDATE ON crm_leads FOR EACH ROW EXECUTE FUNCTION audit_crm_lead();

CREATE FUNCTION guard_crm_followup() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Follow-up history cannot be deleted'; END IF;
  IF TG_OP='INSERT' THEN
    IF NEW.status<>'PENDING' OR EXISTS(SELECT 1 FROM crm_leads WHERE id=NEW.lead_id AND stage='REGISTERED')
      THEN RAISE EXCEPTION 'Pending follow-up requires prospect'; END IF;
    NEW.completed_at:=NULL; NEW.created_at:=clock_timestamp();
  ELSE
    IF OLD.status<>'PENDING' OR NEW.status NOT IN ('DONE','CANCELLED')
      OR ROW(NEW.id,NEW.lead_id,NEW.owner_member_id,NEW.title,NEW.due_at,NEW.created_at)
        IS DISTINCT FROM ROW(OLD.id,OLD.lead_id,OLD.owner_member_id,OLD.title,OLD.due_at,OLD.created_at)
      THEN RAISE EXCEPTION 'Invalid follow-up change'; END IF;
    NEW.completed_at:=clock_timestamp();
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER crm_followup_guard BEFORE INSERT OR UPDATE OR DELETE ON crm_followups FOR EACH ROW EXECUTE FUNCTION guard_crm_followup();
CREATE FUNCTION audit_crm_followup() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  INSERT INTO crm_activities(lead_id,owner_member_id,kind,note)
    VALUES(NEW.lead_id,NEW.owner_member_id,CASE NEW.status WHEN 'PENDING' THEN 'FOLLOWUP_SCHEDULED' WHEN 'DONE' THEN 'FOLLOWUP_DONE' ELSE 'FOLLOWUP_CANCELLED' END,NEW.title);
  RETURN NEW;
END $$;
CREATE TRIGGER crm_followup_audit AFTER INSERT OR UPDATE ON crm_followups FOR EACH ROW EXECUTE FUNCTION audit_crm_followup();

CREATE FUNCTION guard_crm_capture() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  IF NOT EXISTS(SELECT 1 FROM verification_processes p JOIN candidate_verification_proofs proof ON proof.process_id=p.id
    JOIN crm_leads l ON l.id=NEW.lead_id AND l.email_hash=p.email_hash
    JOIN consent_records c ON c.id=NEW.consent_record_id AND c.subject_hash=p.subject_hash AND c.consent_version=NEW.privacy_version
    JOIN registration_consent_documents d ON d.id=NEW.privacy_document_id AND d.status='Published'
      AND d.privacy_version=NEW.privacy_version AND encode(sha256(convert_to(d.privacy_body,'UTF8')),'hex')=NEW.privacy_sha256
    WHERE p.id=NEW.process_id AND p.purpose='crm_capture' AND p.expires_at>clock_timestamp()
      AND proof.id=NEW.proof_id AND proof.method='EMAIL_OTP' AND proof.expires_at>clock_timestamp())
    THEN RAISE EXCEPTION 'Verified contact request and published privacy required'; END IF;
  NEW.requested_at:=clock_timestamp(); RETURN NEW;
END $$;
CREATE TRIGGER crm_capture_guard BEFORE INSERT ON crm_capture_receipts FOR EACH ROW EXECUTE FUNCTION guard_crm_capture();
CREATE FUNCTION audit_crm_capture() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  INSERT INTO crm_activities(lead_id,owner_member_id,kind)
    SELECT id,owner_member_id,'REQUESTED_CONTACT' FROM crm_leads WHERE id=NEW.lead_id;
  RETURN NEW;
END $$;
CREATE TRIGGER crm_capture_audit AFTER INSERT ON crm_capture_receipts FOR EACH ROW EXECUTE FUNCTION audit_crm_capture();

CREATE FUNCTION crm_convert_registered() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  UPDATE crm_leads l SET stage='REGISTERED',registration_id=NEW.registration_id
    WHERE l.stage<>'REGISTERED' AND l.owner_member_id=(SELECT m.sponsor_id FROM registrations r JOIN members m ON m.id=r.member_id WHERE r.id=NEW.registration_id)
      AND l.email_hash=(SELECT email_hash FROM verification_processes WHERE id=NEW.process_id)
      AND crm_registration_matches(l.id,NEW.registration_id);
  RETURN NEW;
END $$;
CREATE TRIGGER crm_registration_conversion AFTER INSERT ON registration_verifications FOR EACH ROW EXECUTE FUNCTION crm_convert_registered();

CREATE TRIGGER crm_activity_time BEFORE INSERT ON crm_activities FOR EACH ROW EXECUTE FUNCTION verification_server_time();
CREATE TRIGGER crm_activity_immutable BEFORE UPDATE OR DELETE ON crm_activities FOR EACH ROW EXECUTE FUNCTION verification_immutable();
CREATE TRIGGER crm_capture_immutable BEFORE UPDATE OR DELETE ON crm_capture_receipts FOR EACH ROW EXECUTE FUNCTION verification_immutable();
CREATE TRIGGER crm_request_immutable BEFORE UPDATE OR DELETE ON crm_requests FOR EACH ROW EXECUTE FUNCTION verification_immutable();
CREATE TRIGGER crm_template_immutable BEFORE UPDATE OR DELETE ON crm_message_templates FOR EACH ROW EXECUTE FUNCTION verification_immutable();
COMMIT;
