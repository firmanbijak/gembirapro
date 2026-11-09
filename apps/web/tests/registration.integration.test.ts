import assert from "node:assert/strict";
import { randomBytes, createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import pg from "pg";
import { RegistrationError } from "../lib/registration/registration.ts";
import { registerVerifiedForTest as registerWithVoucher } from "./helpers/verification.ts";
import { recordConsent } from "../lib/registration/consent.ts";
import { testVoucherAuthorization } from "./helpers/member-authorization.ts";
import { testRecipient } from "./helpers/shipping-recipient.ts";

const { Client, Pool } = pg;
const testUrl = process.env.HEPIPRO_TEST_DB_URL;
const migrationsDir = process.env.HEPIPRO_MIGRATIONS_DIR
  ?? path.resolve(import.meta.dirname, "../../../db/migrations");

function voucherHash(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

test("registration is atomic, idempotent, and rejects concurrent voucher reuse", {
  skip: !testUrl,
}, async () => {
  const admin = new Client({ connectionString: testUrl });
  await admin.connect();
  let schema: string | undefined;
  let pool: InstanceType<typeof Pool> | undefined;
  try {
    const database = await admin.query<{ current_database: string }>("SELECT current_database()");
    assert.equal(database.rows[0].current_database, "hepipro_p02a_test");

    schema = `p03b_it_${process.pid}_${randomBytes(4).toString("hex")}`;
    await admin.query(`CREATE SCHEMA ${schema}`);
    await admin.query(`SET search_path TO ${schema}`);
    for (const file of [
      "0001_p02a_core.up.sql",
      "0002_p02b_commerce.up.sql",
      "0003_p02c_commissions.up.sql",
      "0004_p03b_registration_requests.up.sql",
      "0005_p03d1_consent.up.sql",
      "0006_p03e1_voucher_ownership.up.sql",
      "0007_p03f1_order_shipments.up.sql",
      "0008_candidate_verification.up.sql",
    ]) {
      await admin.query(await readFile(path.join(migrationsDir, file), "utf8"));
    }
    // Verify the new migration can roll back while empty, then reapply it.
    await admin.query(await readFile(path.join(migrationsDir,
      "0004_p03b_registration_requests.down.sql"), "utf8"));
    await admin.query(await readFile(path.join(migrationsDir,
      "0004_p03b_registration_requests.up.sql"), "utf8"));
    pool = new Pool({
      connectionString: testUrl,
      max: 4,
      options: `-c search_path=${schema}`,
    });

    const sponsor = await admin.query<{ id: string; member_code: string }>(
      "INSERT INTO members (status) VALUES ('Aktif') RETURNING id, member_code",
    );
    const inactive = await admin.query<{ member_code: string }>(
      "INSERT INTO members (status) VALUES ('Nonaktif') RETURNING member_code",
    );
    await admin.query("INSERT INTO packages (kind, code, name, is_active) VALUES ('REGISTRATION', 'REG-A', 'Test', true)");
    await admin.query("INSERT INTO packages (kind, code, name, is_active) VALUES ('RO', 'RO-A', 'Test', true)");

    async function addVoucher(code: string, state: "paid" | "unpaid" | "blocked" = "paid") {
      const voucher = await admin.query(
        `INSERT INTO vouchers (code_hash, payment_confirmed_at)
         VALUES (decode($1, 'hex'), clock_timestamp()) RETURNING id`, [voucherHash(code)]);
      await admin.query(`INSERT INTO voucher_ownerships (voucher_id, owner_member_id, verification_ref)
        VALUES ($1,$2,'synthetic-test-proof')`, [voucher.rows[0].id, sponsor.rows[0].id]);
      if (state === "unpaid") await admin.query("UPDATE vouchers SET payment_confirmed_at=NULL WHERE code_hash=decode($1,'hex')", [voucherHash(code)]);
      if (state === "blocked") await admin.query("UPDATE vouchers SET blocked_at=clock_timestamp() WHERE code_hash=decode($1,'hex')", [voucherHash(code)]);
    }

    const consent = await recordConsent(pool, { verifiedSubjectRef: "test-verified-subject",
      consentVersion: "test-v1", accepted: true });
    const base = { sponsorCode: sponsor.rows[0].member_code, packageCode: "REG-A",
      verifiedSubjectRef: "test-verified-subject", consentRecordId: consent.consentRecordId,
      requiredConsentVersion: "test-v1", voucherAuthorization: testVoucherAuthorization(sponsor.rows[0].id),
      recipient: testRecipient };
    await addVoucher("p03b-voucher-one");
    const firstInput = { ...base, voucherCode: "p03b-voucher-one", idempotencyKey: "idempotency-one" };
    const first = await registerWithVoucher(pool, firstInput);
    assert.equal(first.replayed, false);
    const retry = await registerWithVoucher(pool, firstInput);
    assert.equal(retry.replayed, true);
    assert.equal(retry.memberCode, first.memberCode);
    assert.equal(retry.registrationId, first.registrationId);
    await assert.rejects(registerWithVoucher(pool, { ...firstInput, packageCode: "RO-A" }),
      (error: unknown) => error instanceof RegistrationError && error.code === "IDEMPOTENCY_CONFLICT");
    await assert.rejects(registerWithVoucher(pool, { ...firstInput,
      verifiedSubjectRef: "another-verified-subject" }),
    (error: unknown) => error instanceof RegistrationError && error.code === "IDEMPOTENCY_CONFLICT");
    const activated = await admin.query<{ status: string; sponsor_id: string; kind: string }>(
      `SELECT m.status, m.sponsor_id, o.kind FROM members AS m
       JOIN registrations AS r ON r.member_id = m.id
       JOIN orders AS o ON o.id = r.order_id WHERE m.member_code = $1`,
      [first.memberCode],
    );
    assert.deepEqual(activated.rows[0], {
      status: "Aktif", sponsor_id: sponsor.rows[0].id, kind: "REGISTRATION",
    });
    assert.equal((await admin.query("SELECT 1 FROM voucher_redemptions")).rowCount, 1);

    await addVoucher("p03b-voucher-two");
    const concurrent = await Promise.allSettled([
      registerWithVoucher(pool, { ...base, voucherCode: "p03b-voucher-two", idempotencyKey: "idempotency-two-a" }),
      registerWithVoucher(pool, { ...base, voucherCode: "p03b-voucher-two", idempotencyKey: "idempotency-two-b" }),
    ]);
    assert.equal(concurrent.filter((x) => x.status === "fulfilled").length, 1);
    assert.equal(concurrent.filter((x) => x.status === "rejected").length, 1);
    const failed = concurrent.find((x) => x.status === "rejected");
    assert.ok(failed?.status === "rejected" && failed.reason instanceof RegistrationError
      && failed.reason.code === "VOUCHER_UNAVAILABLE");
    assert.equal((await admin.query("SELECT 1 FROM voucher_redemptions")).rowCount, 2);

    await addVoucher("p03b-voucher-three");
    const sameKey = await Promise.all([
      registerWithVoucher(pool, { ...base, voucherCode: "p03b-voucher-three", idempotencyKey: "idempotency-three" }),
      registerWithVoucher(pool, { ...base, voucherCode: "p03b-voucher-three", idempotencyKey: "idempotency-three" }),
    ]);
    assert.equal(sameKey[0].memberCode, sameKey[1].memberCode);
    assert.deepEqual(sameKey.map((x) => x.replayed).sort(), [false, true]);

    await addVoucher("p03b-voucher-four", "unpaid");
    await assert.rejects(registerWithVoucher(pool, { ...base, voucherCode: "p03b-voucher-four",
      idempotencyKey: "idempotency-four" }),
    (error: unknown) => error instanceof RegistrationError && error.code === "VOUCHER_UNAVAILABLE");
    await addVoucher("p03b-voucher-five");
    await assert.rejects(registerWithVoucher(pool, { ...base, sponsorCode: inactive.rows[0].member_code,
      voucherCode: "p03b-voucher-five", idempotencyKey: "idempotency-five" }),
    (error: unknown) => error instanceof RegistrationError && error.code === "SPONSOR_UNAVAILABLE");
    await assert.rejects(registerWithVoucher(pool, { ...base, packageCode: "RO-A",
      voucherCode: "p03b-voucher-five", idempotencyKey: "idempotency-six" }),
    (error: unknown) => error instanceof RegistrationError && error.code === "PACKAGE_UNAVAILABLE");

    // Force a late failure after member/order/registration/redemption inserts.
    // The service must roll everything back and leave the voucher redeemable.
    await admin.query(`CREATE FUNCTION ${schema}.reject_request_for_test() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'forced late failure'; END; $$`);
    await admin.query(`CREATE TRIGGER registration_requests_fail_for_test BEFORE INSERT ON registration_requests
      FOR EACH ROW EXECUTE FUNCTION ${schema}.reject_request_for_test()`);
    const before = await admin.query<{ count: string }>("SELECT count(*) FROM members");
    await assert.rejects(registerWithVoucher(pool, { ...base, voucherCode: "p03b-voucher-five",
      idempotencyKey: "idempotency-seven" }), /forced late failure/);
    assert.equal((await admin.query<{ count: string }>("SELECT count(*) FROM members")).rows[0].count,
      before.rows[0].count);
    assert.equal((await admin.query("SELECT 1 FROM voucher_redemptions WHERE voucher_id = (SELECT id FROM vouchers WHERE code_hash = decode($1, 'hex'))",
      [voucherHash("p03b-voucher-five")])).rowCount, 0);
    await admin.query("DROP TRIGGER registration_requests_fail_for_test ON registration_requests");
    await admin.query(`DROP FUNCTION ${schema}.reject_request_for_test()`);
    const afterFailure = await registerWithVoucher(pool, { ...base,
      voucherCode: "p03b-voucher-five", idempotencyKey: "idempotency-seven" });
    assert.equal(afterFailure.replayed, false);
  } finally {
    if (pool) await pool.end();
    if (schema) {
      await admin.query("SET search_path TO public");
      await admin.query(`DROP SCHEMA ${schema} CASCADE`);
    }
    await admin.end();
  }
});
