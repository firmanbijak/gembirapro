import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import pg from "pg";
import { ConsentError, recordConsent } from "../lib/registration/consent.ts";
import { registerVerifiedForTest as registerWithVoucher } from "./helpers/verification.ts";
import { testVoucherAuthorization } from "./helpers/member-authorization.ts";
import { testRecipient } from "./helpers/shipping-recipient.ts";

const { Client, Pool } = pg;
const testUrl = process.env.HEPIPRO_TEST_DB_URL;
const migrationsDir = process.env.HEPIPRO_MIGRATIONS_DIR
  ?? path.resolve(import.meta.dirname, "../../../db/migrations");

test("consent evidence binds subject/version, preserves server time, and registers atomically", {
  skip: !testUrl,
}, async () => {
  const admin = new Client({ connectionString: testUrl });
  await admin.connect();
  let schema: string | undefined;
  let pool: InstanceType<typeof Pool> | undefined;
  const migration = (name: string) => readFile(path.join(migrationsDir, name), "utf8");
  try {
    assert.equal((await admin.query("SELECT current_database() AS name")).rows[0].name, "hepipro_p02a_test");
    schema = `p03d1_it_${process.pid}_${randomBytes(4).toString("hex")}`;
    await admin.query(`CREATE SCHEMA ${schema}`);
    await admin.query(`SET search_path TO ${schema}`);
    for (const name of ["0001_p02a_core", "0002_p02b_commerce", "0003_p02c_commissions",
      "0004_p03b_registration_requests", "0005_p03d1_consent", "0006_p03e1_voucher_ownership", "0007_p03f1_order_shipments", "0008_candidate_verification"]) {
      await admin.query(await migration(`${name}.up.sql`));
    }
    await admin.query(await migration("0005_p03d1_consent.down.sql"));
    assert.equal((await admin.query("SELECT to_regclass('consent_records') AS name")).rows[0].name, null);
    await admin.query(await migration("0005_p03d1_consent.up.sql"));
    pool = new Pool({ connectionString: testUrl, max: 4, options: `-c search_path=${schema}` });
    const subject = "test-issuer:verified-candidate";
    const before = (await admin.query("SELECT clock_timestamp() AS time")).rows[0].time as Date;
    const evidence = await recordConsent(pool, { verifiedSubjectRef: subject,
      consentVersion: "test-v1", accepted: true });
    const after = (await admin.query("SELECT clock_timestamp() AS time")).rows[0].time as Date;
    assert.ok(evidence.acceptedAt >= before && evidence.acceptedAt <= after);
    const stored = (await admin.query("SELECT * FROM consent_records WHERE id = $1",
      [evidence.consentRecordId])).rows[0];
    assert.equal(stored.subject_hash.toString("hex"), createHash("sha256").update(subject).digest("hex"));
    assert.equal(stored.consent_version, "test-v1");
    // Even direct insertion cannot backdate acceptance using client time.
    const stamped = await admin.query(`INSERT INTO consent_records
      (id, subject_hash, consent_version, accepted_at)
      VALUES ($1, $2, 'test-v1', '2000-01-01') RETURNING accepted_at`,
    [randomUUID(), stored.subject_hash]);
    assert.ok(stamped.rows[0].accepted_at >= before);
    await assert.rejects(admin.query("UPDATE consent_records SET consent_version = 'forged'"), /cannot be modified/);
    await assert.rejects(admin.query("DELETE FROM consent_records"), /cannot be modified/);
    await assert.rejects(admin.query("INSERT INTO consent_records (id, subject_hash, consent_version) VALUES ($1, $2, '')",
      [randomUUID(), stored.subject_hash]), /check constraint/);
    await assert.rejects(admin.query("INSERT INTO consent_records (id, subject_hash, consent_version) VALUES ($1, decode('01','hex'), 'v1')",
      [randomUUID()]), /check constraint/);
    // Rollback must refuse to discard evidence, even when no member exists yet.
    await assert.rejects(admin.query(await migration("0005_p03d1_consent.down.sql")), /rollback refused/);
    await admin.query("ROLLBACK");
    assert.equal((await admin.query("SELECT count(*) AS n FROM consent_records")).rows[0].n, "2");

    const sponsor = (await admin.query("INSERT INTO members (status) VALUES ('Aktif') RETURNING id,member_code")).rows[0];
    await admin.query("INSERT INTO packages (kind, code, name, is_active) VALUES ('REGISTRATION', 'CONSENT-REG', 'Test', true)");
    const voucherCode = "test-consent-voucher";
    const voucher = await admin.query(`INSERT INTO vouchers (code_hash, payment_confirmed_at)
      VALUES ($1, clock_timestamp()) RETURNING id`, [createHash("sha256").update(voucherCode).digest()]);
    await admin.query(`INSERT INTO voucher_ownerships (voucher_id, owner_member_id, verification_ref)
      VALUES ($1,$2,'synthetic-test-proof')`, [voucher.rows[0].id, sponsor.id]);
    const input = { sponsorCode: sponsor.member_code as string, packageCode: "CONSENT-REG", voucherCode,
      idempotencyKey: "consent-request-1", verifiedSubjectRef: subject,
      consentRecordId: evidence.consentRecordId, requiredConsentVersion: "test-v1",
      voucherAuthorization: testVoucherAuthorization(sponsor.id), recipient: testRecipient };
    const counts = async () => (await admin.query(`SELECT
      (SELECT count(*) FROM members) AS members,
      (SELECT count(*) FROM registrations) AS registrations,
      (SELECT count(*) FROM voucher_redemptions) AS redemptions,
      (SELECT count(*) FROM registration_consents) AS consents`)).rows[0];
    const initial = await counts();
    for (const change of [
      { consentRecordId: randomUUID() }, { requiredConsentVersion: "test-v2" },
      { verifiedSubjectRef: "test-issuer:other-candidate" },
    ]) {
      await assert.rejects(registerWithVoucher(pool, { ...input, ...change }),
        (error: unknown) => error instanceof ConsentError && error.code === "CONSENT_UNAVAILABLE");
      assert.deepEqual(await counts(), initial);
    }
    // A failure after all inserts must roll back the consent association as well.
    await admin.query(`CREATE FUNCTION fail_consent_test() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'forced consent rollback'; END; $$`);
    await admin.query(`CREATE TRIGGER fail_consent_test BEFORE INSERT ON registration_requests
      FOR EACH ROW EXECUTE FUNCTION fail_consent_test()`);
    await assert.rejects(registerWithVoucher(pool, input), /forced consent rollback/);
    assert.deepEqual(await counts(), initial);
    await admin.query("DROP TRIGGER fail_consent_test ON registration_requests");
    await admin.query("DROP FUNCTION fail_consent_test()");

    // Knowing a genuine record ID does not let another subject race its owner.
    const raced = await Promise.allSettled([
      registerWithVoucher(pool, input),
      registerWithVoucher(pool, { ...input, verifiedSubjectRef: "test-issuer:attacker",
        idempotencyKey: "consent-request-attacker" }),
    ]);
    assert.equal(raced[0].status, "fulfilled");
    assert.ok(raced[1].status === "rejected" && raced[1].reason instanceof ConsentError);
    const retry = await registerWithVoucher(pool, input);
    assert.equal(retry.replayed, true);
    assert.deepEqual(await counts(), { members: "2", registrations: "1", redemptions: "1", consents: "1" });
    assert.equal((await admin.query("SELECT consent_record_id FROM registration_consents")).rows[0].consent_record_id,
      evidence.consentRecordId);
    await assert.rejects(admin.query("UPDATE registration_consents SET consent_record_id = $1", [randomUUID()]),
      /cannot be modified/);
    await assert.rejects(admin.query("DELETE FROM registration_consents"), /cannot be modified/);
    await assert.rejects(admin.query("INSERT INTO registration_consents VALUES (999999, $1)", [evidence.consentRecordId]),
      /foreign key/);
  } finally {
    if (pool) await pool.end();
    if (schema) {
      await admin.query("SET search_path TO public");
      await admin.query(`DROP SCHEMA ${schema} CASCADE`);
    }
    await admin.end();
  }
});
