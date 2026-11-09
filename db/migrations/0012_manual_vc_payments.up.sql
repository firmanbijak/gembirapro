BEGIN;

-- Private details are encrypted by the server, never hardcoded or put in audit text.
CREATE TABLE company_bank_accounts (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    code text NOT NULL CHECK (code~'^[A-Za-z0-9._:-]{1,100}$'),
    version integer NOT NULL CHECK (version>0),
    details_ciphertext bytea NOT NULL CHECK (octet_length(details_ciphertext)>28),
    account_hash bytea NOT NULL CHECK (octet_length(account_hash)=32),
    enabled boolean NOT NULL,
    configured_by bigint NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE(code,version)
);
CREATE TABLE manual_vc_orders (
    order_id bigint PRIMARY KEY REFERENCES voucher_purchase_details(order_id) ON DELETE RESTRICT,
    bank_account_id bigint NOT NULL REFERENCES company_bank_accounts(id) ON DELETE RESTRICT,
    status text NOT NULL CHECK (status IN ('WAITING_PAYMENT','WAITING_VERIFICATION','PAID','REJECTED')),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE manual_vc_submissions (
    id uuid PRIMARY KEY,
    order_id bigint NOT NULL UNIQUE REFERENCES manual_vc_orders(order_id) ON DELETE RESTRICT,
    submitted_by bigint NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
    storage_key uuid NOT NULL UNIQUE,
    content_hash bytea NOT NULL CHECK (octet_length(content_hash)=32),
    content_type text NOT NULL CHECK (content_type IN ('image/png','image/jpeg')),
    byte_length integer NOT NULL CHECK (byte_length BETWEEN 1 AND 5242880),
    key_hash bytea NOT NULL CHECK (octet_length(key_hash)=32),
    submitted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE(id,order_id)
);
CREATE TABLE manual_vc_decisions (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    order_id bigint NOT NULL UNIQUE REFERENCES manual_vc_orders(order_id) ON DELETE RESTRICT,
    submission_id uuid NOT NULL UNIQUE,
    decision text NOT NULL CHECK (decision IN ('APPROVED','REJECTED')),
    actor_member_id bigint NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
    key_hash bytea NOT NULL CHECK (octet_length(key_hash)=32),
    request_hash bytea NOT NULL CHECK (octet_length(request_hash)=32),
    statement_transaction_hash bytea UNIQUE CHECK (octet_length(statement_transaction_hash)=32),
    matched_amount_idr bigint CHECK (matched_amount_idr>0),
    evidence_ciphertext bytea NOT NULL CHECK (octet_length(evidence_ciphertext)>28),
    decided_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    FOREIGN KEY(submission_id,order_id) REFERENCES manual_vc_submissions(id,order_id) ON DELETE RESTRICT,
    CHECK ((decision='APPROVED' AND statement_transaction_hash IS NOT NULL AND matched_amount_idr IS NOT NULL)
        OR (decision='REJECTED' AND statement_transaction_hash IS NULL AND matched_amount_idr IS NULL))
);
CREATE TABLE manual_vc_audit (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    actor_member_id bigint NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
    order_id bigint REFERENCES manual_vc_orders(order_id) ON DELETE RESTRICT,
    bank_account_id bigint REFERENCES company_bank_accounts(id) ON DELETE RESTRICT,
    event text NOT NULL CHECK (event IN ('BANK_CONFIGURED','ORDER_CREATED','PROOF_SUBMITTED','PROOF_VIEWED','PAYMENT_APPROVED','PAYMENT_REJECTED')),
    recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX manual_vc_audit_order_idx ON manual_vc_audit(order_id,id);
CREATE INDEX manual_vc_orders_status_idx ON manual_vc_orders(status,order_id);

CREATE TABLE transaction_notifications (
    id uuid PRIMARY KEY,
    order_id bigint NOT NULL REFERENCES manual_vc_orders(order_id) ON DELETE RESTRICT,
    event text NOT NULL CHECK (event IN ('ORDER_CREATED','PAYMENT_SUBMITTED','PAYMENT_APPROVED','PAYMENT_REJECTED','VOUCHERS_ISSUED')),
    channel text NOT NULL CHECK (channel IN ('EMAIL','WHATSAPP')),
    recipient_ciphertext bytea NOT NULL CHECK (octet_length(recipient_ciphertext)>28),
    state text NOT NULL DEFAULT 'PENDING' CHECK (state IN ('PENDING','SENDING','SENT')),
    attempts integer NOT NULL DEFAULT 0 CHECK (attempts>=0),
    next_attempt_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    lease_token uuid,
    lease_expires_at timestamptz,
    last_error_code text CHECK (last_error_code='DELIVERY_UNAVAILABLE'),
    sent_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE(order_id,event,channel),
    CHECK ((state='SENDING')=(lease_token IS NOT NULL AND lease_expires_at IS NOT NULL)),
    CHECK ((state='SENT')=(sent_at IS NOT NULL))
);
CREATE INDEX transaction_notifications_ready_idx ON transaction_notifications(next_attempt_at,id) WHERE state<>'SENT';

CREATE FUNCTION immutable_manual_vc_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Manual payment evidence and audit are immutable'; END;
$$;
DO $$DECLARE name text; BEGIN
    FOREACH name IN ARRAY ARRAY['company_bank_accounts','manual_vc_submissions','manual_vc_decisions','manual_vc_audit'] LOOP
        EXECUTE format('CREATE TRIGGER immutable_manual_history BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION immutable_manual_vc_history()',name);
    END LOOP;
END$$;
CREATE FUNCTION stamp_manual_vc_history() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE actor bigint;
BEGIN
    IF TG_TABLE_NAME='company_bank_accounts' THEN actor:=NEW.configured_by;NEW.created_at:=clock_timestamp();
    ELSIF TG_TABLE_NAME='manual_vc_decisions' THEN actor:=NEW.actor_member_id;NEW.decided_at:=clock_timestamp();
    ELSIF TG_TABLE_NAME='manual_vc_submissions' THEN NEW.submitted_at:=clock_timestamp();
    ELSE NEW.recorded_at:=clock_timestamp(); END IF;
    IF actor IS NOT NULL AND NOT EXISTS(SELECT 1 FROM verification_superadmins s JOIN members m ON m.id=s.member_id
        WHERE s.member_id=actor AND s.enabled AND m.status='Aktif') THEN
        RAISE EXCEPTION 'Active Superadmin required'; END IF;
    RETURN NEW;
END;
$$;
DO $$DECLARE name text; BEGIN
    FOREACH name IN ARRAY ARRAY['company_bank_accounts','manual_vc_submissions','manual_vc_decisions','manual_vc_audit'] LOOP
        EXECUTE format('CREATE TRIGGER server_manual_time BEFORE INSERT ON %I FOR EACH ROW EXECUTE FUNCTION stamp_manual_vc_history()',name);
    END LOOP;
END$$;
CREATE FUNCTION guard_manual_vc_order() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Manual payment history cannot be deleted'; END IF;
    IF TG_OP='INSERT' THEN
        NEW.created_at:=clock_timestamp();
        IF NEW.status<>'WAITING_PAYMENT' THEN RAISE EXCEPTION 'Manual order must start unpaid'; END IF;
    ELSIF NEW.order_id<>OLD.order_id OR NEW.bank_account_id<>OLD.bank_account_id OR NEW.created_at<>OLD.created_at
        OR NOT ((OLD.status='WAITING_PAYMENT' AND NEW.status='WAITING_VERIFICATION')
            OR (OLD.status='WAITING_VERIFICATION' AND NEW.status IN ('PAID','REJECTED'))) THEN
        RAISE EXCEPTION 'Invalid manual payment transition';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER manual_vc_orders_guard BEFORE INSERT OR UPDATE OR DELETE ON manual_vc_orders
FOR EACH ROW EXECUTE FUNCTION guard_manual_vc_order();

CREATE FUNCTION check_manual_vc_complete() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE oid bigint; current_order record; approved record;
BEGIN
    IF TG_TABLE_NAME='orders' THEN oid:=NEW.id; ELSE oid:=NEW.order_id; END IF;
    SELECT m.*,o.status AS core_status,o.member_id INTO current_order FROM manual_vc_orders m JOIN orders o ON o.id=m.order_id WHERE m.order_id=oid;
    IF NOT FOUND THEN RETURN NULL; END IF;
    IF current_order.status='WAITING_PAYMENT' THEN
        IF EXISTS(SELECT 1 FROM manual_vc_submissions WHERE order_id=oid) OR current_order.core_status<>'payment_pending' THEN
            RAISE EXCEPTION 'Unpaid order cannot have confirmation or settlement'; END IF;
    ELSE
        IF NOT EXISTS(SELECT 1 FROM manual_vc_submissions WHERE order_id=oid AND submitted_by=current_order.member_id) THEN
            RAISE EXCEPTION 'Buyer confirmation required'; END IF;
        IF current_order.status='WAITING_VERIFICATION' THEN
            IF current_order.core_status<>'payment_pending' OR EXISTS(SELECT 1 FROM manual_vc_decisions WHERE order_id=oid) THEN
                RAISE EXCEPTION 'Pending verification cannot be settled'; END IF;
        ELSE
            SELECT * INTO approved FROM manual_vc_decisions WHERE order_id=oid;
            IF NOT FOUND THEN RAISE EXCEPTION 'Audited decision required'; END IF;
            IF current_order.status='PAID' THEN
                IF approved.decision<>'APPROVED' OR current_order.core_status<>'paid' OR NOT EXISTS(
                    SELECT 1 FROM payments p JOIN voucher_purchase_details d ON d.order_id=p.order_id
                    JOIN voucher_purchase_groups g ON g.id=d.group_id WHERE p.order_id=oid AND p.provider='manual-bank'
                    AND p.amount_idr=approved.matched_amount_idr AND p.amount_idr=g.payable_total_idr
                    AND p.transaction_ref='bank-mutation:'||encode(approved.statement_transaction_hash,'hex')
                ) THEN RAISE EXCEPTION 'Manual approval must match settlement and bank mutation'; END IF;
            ELSIF approved.decision<>'REJECTED' OR current_order.core_status<>'payment_pending'
                OR EXISTS(SELECT 1 FROM payments WHERE order_id=oid) THEN
                RAISE EXCEPTION 'Rejected payment cannot issue vouchers';
            END IF;
            IF NOT EXISTS(SELECT 1 FROM manual_vc_audit WHERE order_id=oid AND actor_member_id=approved.actor_member_id
                AND event=CASE WHEN approved.decision='APPROVED' THEN 'PAYMENT_APPROVED' ELSE 'PAYMENT_REJECTED' END) THEN
                RAISE EXCEPTION 'Decision audit required'; END IF;
        END IF;
    END IF;
    RETURN NULL;
END;
$$;
DO $$DECLARE name text; BEGIN
    FOREACH name IN ARRAY ARRAY['orders','manual_vc_orders','manual_vc_submissions','manual_vc_decisions','payments'] LOOP
        EXECUTE format('CREATE CONSTRAINT TRIGGER manual_vc_complete AFTER INSERT OR UPDATE ON %I DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_manual_vc_complete()',name);
    END LOOP;
END$$;

COMMIT;
