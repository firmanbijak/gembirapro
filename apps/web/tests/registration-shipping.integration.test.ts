import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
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

test("P03-F2 registration commits one shipping detail with its existing order and redeem", {
  skip: !testUrl, timeout: 60_000,
}, async (t) => {
  const admin = new Client({ connectionString: testUrl });
  await admin.connect();
  let schema: string | undefined;
  let pool: InstanceType<typeof Pool> | undefined;
  let gate: InstanceType<typeof Client> | undefined;
  try {
    assert.equal((await admin.query("SELECT current_database() AS name")).rows[0].name, "hepipro_p02a_test");
    schema = `p03f2_it_${process.pid}_${randomBytes(4).toString("hex")}`;
    await admin.query(`CREATE SCHEMA ${schema}`);
    await admin.query(`SET search_path TO ${schema}`);
    for (const file of (await readdir(migrationsDir)).filter(name => name.endsWith('.up.sql')).sort()) {
      await admin.query(await readFile(path.join(migrationsDir, file), "utf8"));
    }
    pool = new Pool({ connectionString: testUrl, max: 4, options: `-c search_path=${schema}`,
      application_name: `${schema}_core` });
    const db = pool;
    // All identities, payment markers and recipient data are synthetic fixtures;
    // this disposable schema does not supply real-world verification evidence.
    const [sponsor, owner] = (await admin.query(`INSERT INTO members (status)
      VALUES ('Aktif'),('Aktif') RETURNING id,member_code`)).rows;
    const packages = (await admin.query(`INSERT INTO packages (kind,code,name,is_active)
      VALUES ('REGISTRATION','F2-A','Test A',true),('REGISTRATION','F2-B','Test B',true) RETURNING id,code`)).rows;
    const consent = await recordConsent(db, { verifiedSubjectRef: "test-f2:candidate", consentVersion: "test-v1", accepted: true });
    const base = { sponsorCode: sponsor.member_code as string, packageCode: "F2-B",
      verifiedSubjectRef: "test-f2:candidate", consentRecordId: consent.consentRecordId, requiredConsentVersion: "test-v1",
      voucherAuthorization: testVoucherAuthorization(owner.id), recipient: testRecipient };
    let sequence = 0;
    async function input(key: string) {
      const voucherCode = `synthetic-f2-${++sequence}`;
      const voucherId = (await admin.query(`INSERT INTO vouchers (code_hash,payment_confirmed_at)
        VALUES ($1,clock_timestamp()) RETURNING id`, [createHash("sha256").update(voucherCode).digest()])).rows[0].id as string;
      await admin.query(`INSERT INTO voucher_ownerships (voucher_id,owner_member_id,verification_ref)
        VALUES ($1,$2,'synthetic-test-proof')`, [voucherId, owner.id]);
      return { voucherId, request: { ...base, voucherCode, idempotencyKey: key } };
    }
    const counts = async (): Promise<Record<string, string>> => (await admin.query(`SELECT
      (SELECT count(*) FROM members) AS members, (SELECT count(*) FROM orders) AS orders,
      (SELECT count(*) FROM registrations) AS registrations, (SELECT count(*) FROM voucher_redemptions) AS redemptions,
      (SELECT count(*) FROM registration_requests) AS requests, (SELECT count(*) FROM registration_consents) AS consents,
      (SELECT count(*) FROM order_shipments) AS shipments, (SELECT count(*) FROM shipment_status_history) AS history`)).rows[0];

    await t.test("snapshot uses entered recipient and selected package, with exactly one sales order", async () => {
      const source = await input("test-shipping-create");
      const result = await registerWithVoucher(db, source.request);
      const row = (await admin.query(`SELECT s.*, r.member_id, d.owner_member_id, o.package_id AS selected_package
        FROM registrations r JOIN orders o ON o.id=r.order_id JOIN order_shipments s ON s.order_id=o.id
        JOIN voucher_redemptions d ON d.voucher_id=r.voucher_id WHERE r.id=$1`, [result.registrationId])).rows[0];
      assert.equal(row.voucher_id, source.voucherId);
      assert.equal(row.recipient_member_id, row.member_id);
      assert.notEqual(row.recipient_member_id, owner.id);
      assert.notEqual(row.recipient_member_id, sponsor.id);
      assert.equal(row.owner_member_id, owner.id);
      assert.equal(row.package_id, packages[1].id);
      assert.equal(row.package_id, row.selected_package);
      assert.equal(row.recipient_name, testRecipient.name);
      assert.equal(row.recipient_phone, testRecipient.phone);
      assert.equal(row.recipient_address_snapshot, testRecipient.address);
      assert.equal(row.status, "Menunggu Proses");
      assert.equal(row.changed_by_ref, `member:${owner.id}`);
      assert.deepEqual(await counts(), { members: "3", orders: "1", registrations: "1", redemptions: "1",
        requests: "1", consents: "1", shipments: "1", history: "1" });
    });

    await t.test("identical retry preserves order/snapshot; recipient or package changes conflict", async () => {
      const source = await input("test-shipping-retry");
      const first = await registerWithVoucher(db, source.request);
      const before = await counts();
      assert.deepEqual(await registerWithVoucher(db, source.request), { ...first, replayed: true });
      assert.deepEqual(await registerWithVoucher(db, { ...source.request,
        recipient: { ...testRecipient, address: `\n${testRecipient.address}\n` } }), { ...first, replayed: true });
      for (const change of [
        { recipient: { ...testRecipient, name: "Nama Berbeda" } },
        { recipient: { ...testRecipient, phone: "080000000001" } },
        { recipient: { ...testRecipient, address: "Alamat Berbeda" } }, { packageCode: "F2-A" },
      ]) {
        await assert.rejects(registerWithVoucher(db, { ...source.request, ...change }),
          (error: unknown) => error instanceof RegistrationError && error.code === "IDEMPOTENCY_CONFLICT");
      }
      assert.deepEqual(await counts(), before);
    });

    await t.test("concurrent retry sees no partial rows and yields only one shipping detail", async () => {
      const source = await input("test-shipping-concurrent"); const before = await counts();
      gate = new Client({ connectionString: testUrl }); await gate.connect();
      const lock = 70302002;
      const gatePid = (await gate.query("SELECT pg_backend_pid() AS id")).rows[0].id as number;
      await gate.query("SELECT pg_advisory_lock($1)", [lock]);
      await admin.query(`CREATE FUNCTION hold_shipping_test() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN PERFORM pg_advisory_xact_lock(${lock}); RETURN NEW; END; $$`);
      await admin.query(`CREATE TRIGGER hold_shipping_test BEFORE INSERT ON registration_requests
        FOR EACH ROW EXECUTE FUNCTION hold_shipping_test()`);
      async function blockedBy(pid: number): Promise<number> {
        for (const deadline = Date.now() + 5000; Date.now() < deadline;) {
          const row = (await admin.query(`SELECT pid FROM pg_stat_activity WHERE application_name=$1
            AND $2=ANY(pg_blocking_pids(pid))`, [`${schema}_core`, pid])).rows[0];
          if (row) return row.pid as number;
          await new Promise((resolve) => setTimeout(resolve, 10));
        }
        throw new Error("Expected database contention for the concurrent retry");
      }
      try {
        const first = registerWithVoucher(db, source.request);
        const firstPid = await blockedBy(gatePid);
        const retry = registerWithVoucher(db, source.request);
        await blockedBy(firstPid);
        assert.deepEqual(await counts(), before);
        await gate.query("SELECT pg_advisory_unlock($1)", [lock]);
        const results = await Promise.all([first, retry]);
        assert.equal(results[0].registrationId, results[1].registrationId);
        assert.deepEqual(results.map((r) => r.replayed).sort(), [false, true]);
        for (const [key, value] of Object.entries(await counts())) {
          assert.equal(BigInt(value) - BigInt(before[key]), BigInt(1));
        }
      } finally {
        await gate.query("SELECT pg_advisory_unlock_all()");
        await admin.query("DROP TRIGGER hold_shipping_test ON registration_requests");
        await admin.query("DROP FUNCTION hold_shipping_test()");
      }
    });

    await t.test("two different requests for the same VC can create only one shipment", async () => {
      const source = await input("test-shipping-race-a"); const before = await counts();
      const results = await Promise.allSettled([
        registerWithVoucher(db, source.request),
        registerWithVoucher(db, { ...source.request, idempotencyKey: "test-shipping-race-b" }),
      ]);
      assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
      assert.equal(results.filter((r) => r.status === "rejected").length, 1);
      assert.equal((await admin.query("SELECT count(*) AS n FROM order_shipments WHERE voucher_id=$1", [source.voucherId])).rows[0].n, "1");
      for (const [key, value] of Object.entries(await counts())) assert.equal(BigInt(value) - BigInt(before[key]), BigInt(1));
    });

    for (const table of ["order_shipments", "shipment_status_history", "registration_requests"]) {
      await t.test(`failure in ${table} rolls back candidate, order, redemption, shipping and audit`, async () => {
        const source = await input(`test-shipping-fail-${table}`); const before = await counts();
        const revision = (await admin.query("SELECT ownership_revision FROM vouchers WHERE id=$1", [source.voucherId])).rows[0].ownership_revision;
        await admin.query(`CREATE FUNCTION fail_shipping_test() RETURNS trigger LANGUAGE plpgsql AS $$
          BEGIN RAISE EXCEPTION 'forced shipping transaction failure'; END; $$`);
        await admin.query(`CREATE TRIGGER fail_shipping_test BEFORE INSERT ON ${table}
          FOR EACH ROW EXECUTE FUNCTION fail_shipping_test()`);
        await assert.rejects(registerWithVoucher(db, source.request), /forced shipping transaction failure/);
        assert.deepEqual(await counts(), before);
        assert.equal((await admin.query("SELECT ownership_revision FROM vouchers WHERE id=$1", [source.voucherId])).rows[0].ownership_revision, revision);
        assert.equal((await admin.query("SELECT owner_member_id FROM voucher_ownerships WHERE voucher_id=$1", [source.voucherId])).rows[0].owner_member_id, owner.id);
        await admin.query(`DROP TRIGGER fail_shipping_test ON ${table}`);
        await admin.query("DROP FUNCTION fail_shipping_test()");
        assert.equal((await registerWithVoucher(db, source.request)).replayed, false);
      });
    }
  } finally {
    if (gate) { await gate.query("SELECT pg_advisory_unlock_all()"); await gate.end(); }
    if (pool) await pool.end();
    if (schema) {
      await admin.query("ROLLBACK");
      await admin.query("SET search_path TO public");
      await admin.query(`DROP SCHEMA ${schema} CASCADE`);
    }
    await admin.end();
  }
});
