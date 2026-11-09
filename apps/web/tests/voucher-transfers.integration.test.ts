import { dummyCredential } from "./helpers/verification.ts";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import pg from "pg";
import { transferVouchers } from "../lib/vouchers/transfers.ts";
import { recordConsent } from "../lib/registration/consent.ts";
import { registerWithVoucher } from "../lib/registration/registration.ts";
import type { VoucherUseAuthorization } from "../lib/registration/voucher-authorization.ts";
import { AuthError } from "../lib/member-api/auth.ts";
import { testRecipient } from "./helpers/shipping-recipient.ts";

const { Client, Pool } = pg;
const testUrl = process.env.HEPIPRO_TEST_DB_URL;
const migrationsDir = process.env.HEPIPRO_MIGRATIONS_DIR
  ?? path.resolve(import.meta.dirname, "../../../db/migrations");
const hash = (value: string) => createHash("sha256").update(value).digest();

test("P03-E1 isolated PostgreSQL ownership, bulk transfer, concurrency and rollback", {
  skip: !testUrl, timeout: 60_000,
}, async (t) => {
  const admin = new Client({ connectionString: testUrl });
  await admin.connect();
  let schema: string | undefined;
  let pool: InstanceType<typeof Pool> | undefined;
  const clients: InstanceType<typeof Client>[] = [];
  const migration = (name: string) => readFile(path.join(migrationsDir, name), "utf8");
  try {
    assert.equal((await admin.query("SELECT current_database() AS name")).rows[0].name, "hepipro_p02a_test");
    schema = `p03e1_it_${process.pid}_${randomBytes(4).toString("hex")}`;
    await admin.query(`CREATE SCHEMA ${schema}`);
    await admin.query(`SET search_path TO ${schema}`);
    for (const name of ["0001_p02a_core", "0002_p02b_commerce", "0003_p02c_commissions",
      "0004_p03b_registration_requests", "0005_p03d1_consent"]) {
      await admin.query(await migration(`${name}.up.sql`));
    }
    const legacyHash = hash("synthetic-legacy-voucher");
    const legacyId = (await admin.query(`INSERT INTO vouchers (code_hash, payment_confirmed_at)
      VALUES ($1, clock_timestamp()) RETURNING id`, [legacyHash])).rows[0].id as string;
    const up = await migration("0006_p03e1_voucher_ownership.up.sql");
    const down = await migration("0006_p03e1_voucher_ownership.down.sql");
    await t.test("migration leaves legacy vouchers unallocated; empty rollback preserves their hashes", async () => {
      await admin.query(up);
      assert.equal((await admin.query("SELECT count(*) AS n FROM voucher_ownerships")).rows[0].n, "0");
      assert.deepEqual((await admin.query("SELECT code_hash FROM vouchers WHERE id=$1", [legacyId])).rows[0].code_hash,
        legacyHash);
      await admin.query(down);
      assert.equal((await admin.query("SELECT to_regclass('voucher_ownerships') AS name")).rows[0].name, null);
      assert.deepEqual((await admin.query("SELECT code_hash FROM vouchers WHERE id=$1", [legacyId])).rows[0].code_hash,
        legacyHash);
      await admin.query(up);
    });
    pool = new Pool({ connectionString: testUrl, max: 4, options: `-c search_path=${schema}` });
    const db = pool;
    async function client() {
      const connection = new Client({ connectionString: testUrl, options: `-c search_path=${schema}`,
        statement_timeout: 10_000 });
      await connection.connect();
      clients.push(connection);
      return connection;
    }
    const member = async () => (await admin.query("INSERT INTO members (status) VALUES ('Aktif') RETURNING id"))
      .rows[0].id as string;
    const sender = await member();
    const recipient = await member();
    const other = await member();
    const packageId = (await admin.query(`INSERT INTO packages (kind, code, name, is_active)
      VALUES ('REGISTRATION','E1-REG','Test',true) RETURNING id`)).rows[0].id as string;
    let sequence = 0;
    async function voucher(owner: string | null = sender, state: "paid" | "unpaid" | "blocked" = "paid") {
      const code = `synthetic-e1-${++sequence}`;
      const id = (await admin.query(`INSERT INTO vouchers (code_hash, payment_confirmed_at)
        VALUES ($1, clock_timestamp()) RETURNING id`, [hash(code)])).rows[0].id as string;
      if (owner) await admin.query(`INSERT INTO voucher_ownerships
        (voucher_id, owner_member_id, verification_ref, verified_at)
        VALUES ($1,$2,'test-verified-ownership','2000-01-01')`, [id, owner]);
      if (state === "unpaid") await admin.query("UPDATE vouchers SET payment_confirmed_at=NULL WHERE id=$1", [id]);
      if (state === "blocked") await admin.query("UPDATE vouchers SET blocked_at=clock_timestamp() WHERE id=$1", [id]);
      return { id, code };
    }
    async function redeem(connection: InstanceType<typeof Client>, id: string, expectedOwner: string | null) {
      // Caller owns the surrounding transaction so failed redeem removes all fixtures.
      const buyer = (await connection.query("INSERT INTO members (status) VALUES ('Aktif') RETURNING id")).rows[0].id;
      const order = (await connection.query(`INSERT INTO orders (member_id, package_id, kind, status)
        VALUES ($1,$2,'REGISTRATION','created') RETURNING id`, [buyer, packageId])).rows[0].id;
      const registration = (await connection.query(`INSERT INTO registrations (member_id,order_id,voucher_id)
        VALUES ($1,$2,$3) RETURNING id`, [buyer, order, id])).rows[0].id;
      await connection.query(`INSERT INTO voucher_redemptions
        (voucher_id,registration_id,redeemed_by_member_id,owner_member_id) VALUES ($1,$2,$3,$4)`,
      [id, registration, buyer, expectedOwner]);
    }
    const transfer = (ids: string[], key: string, to = recipient, from = sender) => transferVouchers(db, {
      senderMemberId: from, recipientMemberId: to, voucherIds: ids, idempotencyKey: key,
    });
    const sqlTransfer = (c: InstanceType<typeof Client>, ids: string[], key: string, to = recipient, from = sender) =>
      c.query("SELECT * FROM transfer_owned_vouchers($1,$2,$3::bigint[],$4)", [from, to, ids, hash(key)]);
    const owner = async (id: string) => (await admin.query(
      "SELECT owner_member_id FROM voucher_ownerships WHERE voucher_id=$1", [id])).rows[0]?.owner_member_id;
    const auditCounts = async () => (await admin.query(`SELECT
      (SELECT count(*) FROM voucher_transfer_batches) AS batches,
      (SELECT count(*) FROM voucher_ownership_history) AS events`)).rows[0];
    async function waitBlocked(c: InstanceType<typeof Client>) {
      const pid = (await admin.query("SELECT pid FROM pg_stat_activity WHERE application_name=$1", [
        `e1-${clients.indexOf(c)}`,
      ])).rows[0]?.pid;
      assert.ok(pid);
      const until = Date.now() + 5000;
      while (Date.now() < until) {
        const result = await admin.query("SELECT cardinality(pg_blocking_pids($1)) AS n", [pid]);
        if (result.rows[0].n > 0) return;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      assert.fail("Expected the competing transaction to block on its database lock");
    }
    async function namedClient() {
      const c = await client();
      await c.query("SELECT set_config('application_name',$1,false)", [`e1-${clients.indexOf(c)}`]);
      return c;
    }

    await t.test("owner PK/FKs, verified timestamp and immutable audit enforce ownership integrity", async () => {
      const v = await voucher();
      const row = (await admin.query("SELECT * FROM voucher_ownerships WHERE voucher_id=$1", [v.id])).rows[0];
      assert.ok(row.verified_at.getUTCFullYear() > 2000);
      await assert.rejects(admin.query(`INSERT INTO voucher_ownerships
        (voucher_id,owner_member_id,verification_ref) VALUES ($1,$2,'test-proof')`, [v.id, other]), /unique constraint/);
      const unowned = await voucher(null);
      await assert.rejects(admin.query(`INSERT INTO voucher_ownerships
        (voucher_id,owner_member_id,verification_ref) VALUES ($1,999999,'test-proof')`, [unowned.id]), /foreign key/);
      await assert.rejects(admin.query(`INSERT INTO voucher_ownerships
        (voucher_id,owner_member_id,verification_ref) VALUES ($1,$2,'')`, [unowned.id, sender]), /check constraint/);
      await assert.rejects(admin.query("UPDATE voucher_ownerships SET owner_member_id=$1 WHERE voucher_id=$2",
        [other, v.id]), /Invalid voucher ownership change/);
      await assert.rejects(admin.query("DELETE FROM voucher_ownerships WHERE voucher_id=$1", [v.id]), /cannot be deleted/);
      await assert.rejects(admin.query("UPDATE voucher_ownership_history SET to_member_id=$1", [other]), /cannot be modified/);
      await assert.rejects(admin.query("DELETE FROM voucher_ownership_history"), /cannot be modified/);
      await assert.rejects(admin.query(`INSERT INTO voucher_ownership_history (voucher_id,to_member_id,verification_ref)
        VALUES ($1,$2,'forged')`, [unowned.id, sender]), /generated by ownership changes only/);
    });

    await t.test("single/bulk transfer and canonical idempotent retry preserve hash and payment evidence", async () => {
      const a = await voucher(); const b = await voucher();
      const before = (await admin.query("SELECT id,code_hash,payment_confirmed_at FROM vouchers WHERE id=ANY($1::bigint[]) ORDER BY id",
        [[a.id, b.id]])).rows;
      const result = await transfer([b.id, a.id], "test-bulk-success");
      assert.equal(result.replayed, false);
      assert.deepEqual(await transfer([a.id, b.id], "test-bulk-success"), { ...result, replayed: true });
      assert.equal(await owner(a.id), recipient);
      assert.equal(await owner(b.id), recipient);
      assert.deepEqual((await admin.query("SELECT id,code_hash,payment_confirmed_at FROM vouchers WHERE id=ANY($1::bigint[]) ORDER BY id",
        [[a.id, b.id]])).rows, before);
      assert.equal((await admin.query("SELECT count(*) AS n FROM voucher_ownership_history WHERE transfer_batch_id=$1",
        [result.batchId])).rows[0].n, "2");
      await assert.rejects(transfer([a.id, b.id], "test-bulk-success", other), /idempotency conflict/);
      await assert.rejects(transfer([a.id], "test-bulk-success"), /idempotency conflict/);
      const returning = await transfer([a.id], "test-single-return", sender, recipient);
      assert.equal(returning.replayed, false);
      assert.equal(await owner(a.id), sender);
      await assert.rejects(admin.query("UPDATE voucher_transfer_batches SET recipient_member_id=$1", [other]), /cannot be modified/);
    });

    await t.test("unavailable, unowned, missing or foreign vouchers fail the entire bulk", async () => {
      const valid = await voucher();
      const c = await namedClient();
      const used = await voucher();
      await c.query("BEGIN"); await redeem(c, used.id, sender); await c.query("COMMIT");
      const invalid = [legacyId, (await voucher(null)).id, (await voucher(other)).id,
        (await voucher(sender, "unpaid")).id, (await voucher(sender, "blocked")).id, used.id, "999999"];
      for (const [i, badId] of invalid.entries()) {
        const before = await auditCounts();
        await assert.rejects(transfer([valid.id, badId], `test-invalid-${i}`), /unavailable or not owned/);
        assert.equal(await owner(valid.id), sender);
        assert.deepEqual(await auditCounts(), before);
      }
      await assert.rejects(admin.query("SELECT * FROM transfer_owned_vouchers($1,$2,$3::bigint[],$4)",
        [sender, recipient, [valid.id, valid.id], hash("test-duplicates")]), /Invalid voucher transfer input/);
      await assert.rejects(admin.query("SELECT * FROM transfer_owned_vouchers($1,$2,$3::bigint[],$4)",
        [sender, recipient, [valid.id, null], hash("test-null-id")]), /Invalid voucher transfer input/);
      await c.query("BEGIN");
      await assert.rejects(redeem(c, legacyId, sender), /requires verified matching owner/);
      await c.query("ROLLBACK");
      assert.equal(await owner(legacyId), undefined);
    });

    await t.test("late failure and incomplete direct batch roll back every ownership/audit change", async () => {
      const a = await voucher(); const b = await voucher();
      const before = await auditCounts();
      await admin.query(`CREATE FUNCTION fail_e1_batch_test() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN IF NEW.voucher_id = ${b.id} THEN RAISE EXCEPTION 'forced bulk failure'; END IF; RETURN NEW; END; $$`);
      await admin.query(`CREATE TRIGGER zz_fail_e1_batch_test AFTER UPDATE ON voucher_ownerships
        FOR EACH ROW EXECUTE FUNCTION fail_e1_batch_test()`);
      await assert.rejects(transfer([a.id, b.id], "test-late-failure"), /forced bulk failure/);
      assert.equal(await owner(a.id), sender); assert.equal(await owner(b.id), sender);
      assert.deepEqual(await auditCounts(), before);
      await admin.query("DROP TRIGGER zz_fail_e1_batch_test ON voucher_ownerships");
      await admin.query("DROP FUNCTION fail_e1_batch_test()");
      assert.equal((await transfer([a.id, b.id], "test-late-failure")).replayed, false);
      const c = await namedClient();
      const incomplete = await voucher();
      const untouched = await voucher();
      const checkpoint = await auditCounts();
      await c.query("BEGIN");
      const batch = (await c.query(`INSERT INTO voucher_transfer_batches
        (sender_member_id,recipient_member_id,key_hash,voucher_ids) VALUES ($1,$2,$3,$4) RETURNING id`,
      [sender, recipient, hash("test-incomplete"), [incomplete.id, untouched.id]])).rows[0].id;
      await c.query("UPDATE voucher_ownerships SET owner_member_id=$1,last_transfer_batch_id=$2 WHERE voucher_id=$3",
        [recipient, batch, incomplete.id]);
      await assert.rejects(c.query("COMMIT"), /must complete atomically/);
      assert.equal(await owner(incomplete.id), sender);
      assert.equal(await owner(untouched.id), sender);
      assert.deepEqual(await auditCounts(), checkpoint);
    });

    await t.test("concurrent double transfer has one winner; identical retry records one batch", async () => {
      const a = await voucher(); const b = await voucher();
      const result = await Promise.allSettled([
        transfer([a.id, b.id], "test-race-to-one"), transfer([b.id, a.id], "test-race-to-other", other),
      ]);
      assert.equal(result.filter((r) => r.status === "fulfilled").length, 1);
      assert.equal(result.filter((r) => r.status === "rejected").length, 1);
      assert.equal(await owner(a.id), await owner(b.id));
      const retryVoucher = await voucher();
      const before = await auditCounts();
      const retries = await Promise.all([
        transfer([retryVoucher.id], "test-concurrent-retry"), transfer([retryVoucher.id], "test-concurrent-retry"),
      ]);
      assert.equal(retries[0].batchId, retries[1].batchId);
      assert.deepEqual(retries.map((r) => r.replayed).sort(), [false, true]);
      const after = await auditCounts();
      assert.equal(BigInt(after.batches) - BigInt(before.batches), BigInt(1));
      assert.equal(BigInt(after.events) - BigInt(before.events), BigInt(1));
    });

    await t.test("transfer wins held row lock: stale-owner redeem fails, new owner can redeem once", async () => {
      const v = await voucher(); const mover = await namedClient(); const redeemer = await namedClient();
      await mover.query("BEGIN"); await sqlTransfer(mover, [v.id], "test-transfer-wins");
      await redeemer.query("BEGIN");
      const redemption = redeem(redeemer, v.id, sender).then(() => null, (error: unknown) => error);
      await waitBlocked(redeemer);
      await mover.query("COMMIT");
      const error = await redemption;
      assert.ok(error instanceof Error && /requires verified matching owner/.test(error.message));
      await redeemer.query("ROLLBACK");
      assert.equal((await admin.query("SELECT 1 FROM voucher_redemptions WHERE voucher_id=$1", [v.id])).rowCount, 0);
      assert.equal(await owner(v.id), recipient);
      await redeemer.query("BEGIN"); await redeem(redeemer, v.id, recipient); await redeemer.query("COMMIT");
      await assert.rejects(transfer([v.id], "test-after-redeem", other, recipient), /unavailable or not owned/);
      const retry = await transfer([v.id], "test-transfer-wins");
      assert.equal(retry.replayed, true);
      await redeemer.query("BEGIN");
      await assert.rejects(redeem(redeemer, v.id, recipient), /unique constraint|already|unavailable/);
      await redeemer.query("ROLLBACK");
    });

    await t.test("redeem wins held row lock: waiting transfer fails without creating history", async () => {
      const v = await voucher(); const redeemer = await namedClient(); const mover = await namedClient();
      await redeemer.query("BEGIN"); await redeem(redeemer, v.id, sender);
      const before = await auditCounts();
      const moving = sqlTransfer(mover, [v.id], "test-redeem-wins").then(() => null, (error: unknown) => error);
      await waitBlocked(mover);
      await redeemer.query("COMMIT");
      const error = await moving;
      assert.ok(error instanceof Error && /unavailable or not owned/.test(error.message));
      assert.equal(await owner(v.id), sender);
      assert.deepEqual(await auditCounts(), before);
      assert.equal((await admin.query("SELECT owner_member_id FROM voucher_redemptions WHERE voucher_id=$1",
        [v.id])).rows[0].owner_member_id, sender);
    });

    await t.test("stale REPEATABLE READ snapshots cannot bypass transfer/redeem serialization", async () => {
      const v = await voucher(); const stale = await namedClient();
      await stale.query("BEGIN ISOLATION LEVEL REPEATABLE READ");
      await stale.query("SELECT count(*) FROM vouchers");
      await transfer([v.id], "test-repeatable-transfer");
      await assert.rejects(redeem(stale, v.id, sender), /could not serialize access/);
      await stale.query("ROLLBACK");
      assert.equal(await owner(v.id), recipient);
      assert.equal((await admin.query("SELECT 1 FROM voucher_redemptions WHERE voucher_id=$1", [v.id])).rowCount, 0);
      const used = await voucher(); const redeemer = await namedClient();
      await stale.query("BEGIN ISOLATION LEVEL REPEATABLE READ");
      await stale.query("SELECT count(*) FROM vouchers");
      await redeemer.query("BEGIN"); await redeem(redeemer, used.id, sender); await redeemer.query("COMMIT");
      const before = await auditCounts();
      await assert.rejects(sqlTransfer(stale, [used.id], "test-repeatable-redeem"), /could not serialize access/);
      await stale.query("ROLLBACK");
      assert.equal(await owner(used.id), sender);
      assert.deepEqual(await auditCounts(), before);
    });

    await t.test("P03-B rejects a fabricated authorization without partial registration", async () => {
      const v = await voucher();
      const consent = await recordConsent(db, { verifiedSubjectRef: "test-e1:subject",
        consentVersion: "test-v1", accepted: true });
      const counts = async () => (await admin.query(`SELECT
        (SELECT count(*) FROM members) AS members,
        (SELECT count(*) FROM registrations) AS registrations,
        (SELECT count(*) FROM registration_consents) AS consents`)).rows[0];
      const before = await counts();
      const sponsorCode = (await admin.query("SELECT member_code FROM members WHERE id=$1", [sender])).rows[0].member_code;
      await assert.rejects(registerWithVoucher(db, { sponsorCode, packageCode: "E1-REG", voucherCode: v.code,
        idempotencyKey: "test-core-no-owner", verifiedSubjectRef: "test-e1:subject",
        consentRecordId: consent.consentRecordId, requiredConsentVersion: "test-v1",
        voucherAuthorization: {} as VoucherUseAuthorization, verification: dummyCredential, recipient: testRecipient }), AuthError);
      assert.deepEqual(await counts(), before);
      assert.equal((await admin.query("SELECT 1 FROM voucher_redemptions WHERE voucher_id=$1", [v.id])).rowCount, 0);
    });

    await t.test("rollback refuses to discard populated ownership and audit evidence", async () => {
      const before = await auditCounts();
      await assert.rejects(admin.query(down), /rollback refused/);
      await admin.query("ROLLBACK");
      assert.deepEqual(await auditCounts(), before);
    });
  } finally {
    for (const c of clients) {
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
