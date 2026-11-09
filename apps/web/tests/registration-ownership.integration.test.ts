import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import pg from "pg";
import { RegistrationError } from "../lib/registration/registration.ts";
import { registerVerifiedForTest as registerWithVoucher } from "./helpers/verification.ts";
import { recordConsent } from "../lib/registration/consent.ts";
import { transferVouchers } from "../lib/vouchers/transfers.ts";
import { testVoucherAuthorization } from "./helpers/member-authorization.ts";
import { testRecipient } from "./helpers/shipping-recipient.ts";

const { Client, Pool } = pg;
const testUrl = process.env.HEPIPRO_TEST_DB_URL;
const migrationsDir = process.env.HEPIPRO_MIGRATIONS_DIR
  ?? path.resolve(import.meta.dirname, "../../../db/migrations");
const hash = (text: string) => createHash("sha256").update(text).digest();
const unavailable = (error: unknown) => error instanceof RegistrationError && error.code === "VOUCHER_UNAVAILABLE";

test("P03-E1B registration authorizes the current owner separately from the candidate", {
  skip: !testUrl, timeout: 60_000,
}, async (t) => {
  const admin = new Client({ connectionString: testUrl });
  await admin.connect();
  let schema: string | undefined;
  let pool: InstanceType<typeof Pool> | undefined;
  const connections: InstanceType<typeof Client>[] = [];
  try {
    assert.equal((await admin.query("SELECT current_database() AS name")).rows[0].name, "hepipro_p02a_test");
    schema = `p03e1b_it_${process.pid}_${randomBytes(4).toString("hex")}`;
    await admin.query(`CREATE SCHEMA ${schema}`);
    await admin.query(`SET search_path TO ${schema}`);
    for (const name of ["0001_p02a_core", "0002_p02b_commerce", "0003_p02c_commissions",
      "0004_p03b_registration_requests", "0005_p03d1_consent", "0006_p03e1_voucher_ownership", "0007_p03f1_order_shipments", "0008_candidate_verification"]) {
      await admin.query(await readFile(path.join(migrationsDir, `${name}.up.sql`), "utf8"));
    }
    pool = new Pool({ connectionString: testUrl, max: 4, options: `-c search_path=${schema}`,
      application_name: `${schema}_core` });
    const db = pool;
    // All rows, consent subjects, tokens and payment markers below are synthetic
    // fixtures in this disposable schema, never real-world verification evidence.
    const members = (await admin.query(`INSERT INTO members (status)
      VALUES ('Aktif'),('Aktif'),('Aktif') RETURNING id,member_code`)).rows;
    const [sponsor, owner, recipient] = members;
    await admin.query("INSERT INTO packages (kind,code,name,is_active) VALUES ('REGISTRATION','OWNER-REG','Test',true)");
    const subject = "isolated-test:candidate";
    const consent = await recordConsent(db, { verifiedSubjectRef: subject, consentVersion: "test-v1", accepted: true });
    const ownerAuthorization = testVoucherAuthorization(owner.id);
    const recipientAuthorization = testVoucherAuthorization(recipient.id);
    const base = { sponsorCode: sponsor.member_code as string, packageCode: "OWNER-REG",
      verifiedSubjectRef: subject, consentRecordId: consent.consentRecordId, requiredConsentVersion: "test-v1",
      voucherAuthorization: ownerAuthorization, recipient: testRecipient };
    let number = 0;
    async function voucher(owned = true) {
      const code = `synthetic-owner-voucher-${++number}`;
      const id = (await admin.query(`INSERT INTO vouchers (code_hash,payment_confirmed_at)
        VALUES ($1,clock_timestamp()) RETURNING id`, [hash(code)])).rows[0].id as string;
      if (owned) await admin.query(`INSERT INTO voucher_ownerships (voucher_id,owner_member_id,verification_ref)
        VALUES ($1,$2,'synthetic-test-proof')`, [id, owner.id]);
      return { id, code };
    }
    const registration = (v: { code: string }, key: string) => ({ ...base, voucherCode: v.code, idempotencyKey: key });
    const transfer = (v: { id: string }, key: string) => transferVouchers(db, {
      senderMemberId: owner.id, recipientMemberId: recipient.id, voucherIds: [v.id], idempotencyKey: key,
    });
    const counts = async () => (await admin.query(`SELECT
      (SELECT count(*) FROM members) AS members, (SELECT count(*) FROM orders) AS orders,
      (SELECT count(*) FROM registrations) AS registrations,
      (SELECT count(*) FROM voucher_redemptions) AS redemptions,
      (SELECT count(*) FROM registration_requests) AS requests,
      (SELECT count(*) FROM registration_consents) AS consents`)).rows[0];
    async function connection(label: string) {
      const c = new Client({ connectionString: testUrl, options: `-c search_path=${schema}`,
        application_name: `${schema}_${label}`, statement_timeout: 10_000 });
      await c.connect(); connections.push(c); return c;
    }
    async function waitBlockedBy(blockerPid: number, label: string) {
      const deadline = Date.now() + 5000;
      while (Date.now() < deadline) {
        const result = await admin.query(`SELECT EXISTS (
          SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND application_name=$1
            AND $2 = ANY(pg_blocking_pids(pid))) AS waiting`, [`${schema}_${label}`, blockerPid]);
        if (result.rows[0].waiting) return;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      assert.fail("Expected the tested transaction to wait on its database lock");
    }

    await t.test("redeem records owner, candidate, and sponsor separately and preserves actor-bound retries", async () => {
      const v = await voucher(); const input = registration(v, "test-owner-register");
      const first = await registerWithVoucher(db, input);
      const result = (await admin.query(`SELECT r.member_id, d.owner_member_id, d.redeemed_by_member_id, m.sponsor_id
        FROM registrations r JOIN voucher_redemptions d ON d.registration_id=r.id
        JOIN members m ON m.id=r.member_id WHERE r.id=$1`, [first.registrationId])).rows[0];
      assert.equal(result.owner_member_id, owner.id);
      assert.equal(result.redeemed_by_member_id, result.member_id);
      assert.notEqual(result.member_id, owner.id);
      assert.equal(result.sponsor_id, sponsor.id);
      assert.notEqual(result.sponsor_id, result.owner_member_id);
      assert.deepEqual(await registerWithVoucher(db, input), { ...first, replayed: true });
      await assert.rejects(registerWithVoucher(db, { ...input, voucherAuthorization: recipientAuthorization }),
        (error: unknown) => error instanceof RegistrationError && error.code === "IDEMPOTENCY_CONFLICT");
      await assert.rejects(registerWithVoucher(db, { ...input, idempotencyKey: "test-double-redeem" }), unavailable);
    });

    await t.test("ownerless or foreign-owner VC is rejected without allocation or partial member data", async () => {
      const unowned = await voucher(false); const foreign = await voucher();
      const before = await counts();
      await assert.rejects(registerWithVoucher(db, registration(unowned, "test-no-owner")), unavailable);
      await assert.rejects(registerWithVoucher(db, { ...registration(foreign, "test-wrong-owner"),
        voucherAuthorization: recipientAuthorization }), unavailable);
      assert.deepEqual(await counts(), before);
      assert.equal((await admin.query("SELECT 1 FROM voucher_ownerships WHERE voucher_id=$1", [unowned.id])).rowCount, 0);
    });

    await t.test("completed transfer revokes old owner's use and permits only the new authenticated owner", async () => {
      const v = await voucher(); const input = registration(v, "test-after-transfer");
      await transfer(v, "test-transfer-rights");
      const before = await counts();
      await assert.rejects(registerWithVoucher(db, input), unavailable);
      assert.deepEqual(await counts(), before);
      const first = await registerWithVoucher(db, { ...input, voucherAuthorization: recipientAuthorization });
      assert.equal((await admin.query("SELECT owner_member_id FROM voucher_redemptions WHERE voucher_id=$1", [v.id]))
        .rows[0].owner_member_id, recipient.id);
      assert.equal((await registerWithVoucher(db, { ...input, voucherAuthorization: recipientAuthorization })).registrationId,
        first.registrationId);
    });

    await t.test("registration rechecks ownership after waiting behind a transfer", async () => {
      const v = await voucher(); const mover = await connection("mover");
      const pid = (await mover.query("SELECT pg_backend_pid() AS id")).rows[0].id as number;
      await mover.query("BEGIN");
      await mover.query("SELECT * FROM transfer_owned_vouchers($1,$2,$3::bigint[],$4)",
        [owner.id, recipient.id, [v.id], hash("test-held-transfer")]);
      const before = await counts();
      const pending = registerWithVoucher(db, registration(v, "test-wait-transfer"))
        .then((result) => ({ result, error: undefined }), (error: unknown) => ({ result: undefined, error }));
      await waitBlockedBy(pid, "core");
      await mover.query("COMMIT");
      const attempt = await pending;
      assert.ok(unavailable(attempt.error));
      assert.deepEqual(await counts(), before);
      const actualOwner = await registerWithVoucher(db, { ...registration(v, "test-wait-transfer"),
        voucherAuthorization: recipientAuthorization });
      assert.equal(actualOwner.replayed, false);
    });

    await t.test("registration holding voucher lock wins; waiting transfer cannot move redeemed VC", async () => {
      const v = await voucher(); const gate = await connection("gate"); const mover = await connection("mover-after-core");
      const gatePid = (await gate.query("SELECT pg_backend_pid() AS id")).rows[0].id as number;
      const lock = 70301981;
      await gate.query("SELECT pg_advisory_lock($1)", [lock]);
      await admin.query(`CREATE FUNCTION hold_registration_test() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN PERFORM pg_advisory_xact_lock(${lock}); RETURN NEW; END; $$`);
      await admin.query(`CREATE TRIGGER hold_registration_test BEFORE INSERT ON registration_requests
        FOR EACH ROW EXECUTE FUNCTION hold_registration_test()`);
      try {
        const pending = registerWithVoucher(db, registration(v, "test-held-core"))
          .then((result) => ({ result, error: undefined }), (error: unknown) => ({ result: undefined, error }));
        await waitBlockedBy(gatePid, "core");
        const corePid = (await admin.query(`SELECT pid FROM pg_stat_activity
          WHERE application_name=$1 AND $2=ANY(pg_blocking_pids(pid))`, [`${schema}_core`, gatePid])).rows[0].pid as number;
        const moving = mover.query("SELECT * FROM transfer_owned_vouchers($1,$2,$3::bigint[],$4)",
          [owner.id, recipient.id, [v.id], hash("test-core-wins-transfer")])
          .then(() => undefined, (error: unknown) => error);
        await waitBlockedBy(corePid, "mover-after-core");
        await gate.query("SELECT pg_advisory_unlock($1)", [lock]);
        const completed = await pending;
        assert.equal(completed.error, undefined);
        assert.ok(completed.result);
        const error = await moving;
        assert.ok(error instanceof Error && /unavailable or not owned/.test(error.message));
        assert.equal((await admin.query("SELECT owner_member_id FROM voucher_ownerships WHERE voucher_id=$1", [v.id]))
          .rows[0].owner_member_id, owner.id);
        assert.equal((await admin.query("SELECT 1 FROM voucher_ownership_history WHERE voucher_id=$1 AND transfer_batch_id IS NOT NULL",
          [v.id])).rowCount, 0);
      } finally {
        await gate.query("SELECT pg_advisory_unlock_all()");
        await admin.query("DROP TRIGGER hold_registration_test ON registration_requests");
        await admin.query("DROP FUNCTION hold_registration_test()");
      }
    });

    await t.test("late registration failure rolls back redemption, revision and candidate while retaining owner", async () => {
      const v = await voucher(); const before = await counts();
      const revision = (await admin.query("SELECT ownership_revision FROM vouchers WHERE id=$1", [v.id])).rows[0].ownership_revision;
      await admin.query(`CREATE FUNCTION fail_registration_owner_test() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'forced ownership registration rollback'; END; $$`);
      await admin.query(`CREATE TRIGGER fail_registration_owner_test BEFORE INSERT ON registration_requests
        FOR EACH ROW EXECUTE FUNCTION fail_registration_owner_test()`);
      await assert.rejects(registerWithVoucher(db, registration(v, "test-owner-rollback")), /forced ownership registration rollback/);
      assert.deepEqual(await counts(), before);
      assert.equal((await admin.query("SELECT ownership_revision FROM vouchers WHERE id=$1", [v.id])).rows[0].ownership_revision, revision);
      assert.equal((await admin.query("SELECT owner_member_id FROM voucher_ownerships WHERE voucher_id=$1", [v.id])).rows[0].owner_member_id, owner.id);
      await admin.query("DROP TRIGGER fail_registration_owner_test ON registration_requests");
      await admin.query("DROP FUNCTION fail_registration_owner_test()");
      assert.equal((await registerWithVoucher(db, registration(v, "test-owner-rollback"))).replayed, false);
    });
  } finally {
    for (const c of connections) {
      await c.query("ROLLBACK").catch(() => {});
      await c.end();
    }
    if (pool) await pool.end();
    if (schema) {
      await admin.query("ROLLBACK");
      await admin.query("SET search_path TO public");
      await admin.query(`DROP SCHEMA ${schema} CASCADE`);
    }
    await admin.end();
  }
});
