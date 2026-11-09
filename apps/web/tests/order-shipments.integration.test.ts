import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import pg from "pg";

const { Client } = pg;
const testUrl = process.env.HEPIPRO_TEST_DB_URL;
const migrationsDir = process.env.HEPIPRO_MIGRATIONS_DIR
  ?? path.resolve(import.meta.dirname, "../../../db/migrations");

test("P03-F1 shipping schema reuses orders and enforces atomic unique fulfillment", {
  skip: !testUrl, timeout: 60_000,
}, async (t) => {
  const admin = new Client({ connectionString: testUrl });
  await admin.connect();
  let schema: string | undefined;
  const clients: InstanceType<typeof Client>[] = [];
  const migration = (name: string) => readFile(path.join(migrationsDir, name), "utf8");
  try {
    assert.equal((await admin.query("SELECT current_database() AS name")).rows[0].name, "hepipro_p02a_test");
    schema = `p03f1_it_${process.pid}_${randomBytes(4).toString("hex")}`;
    await admin.query(`CREATE SCHEMA ${schema}`);
    await admin.query(`SET search_path TO ${schema}`);
    for (const name of ["0001_p02a_core", "0002_p02b_commerce", "0003_p02c_commissions",
      "0004_p03b_registration_requests", "0005_p03d1_consent", "0006_p03e1_voucher_ownership"]) {
      await admin.query(await migration(`${name}.up.sql`));
    }
    // Synthetic data only, in this disposable schema. No real payment, identity,
    // recipient or shipment is created by these fixtures.
    const owner = (await admin.query("INSERT INTO members (status) VALUES ('Aktif') RETURNING id")).rows[0].id as string;
    const packages = (await admin.query(`INSERT INTO packages (kind,code,name,is_active)
      VALUES ('REGISTRATION','SHIP-A','Test A',true),('REGISTRATION','SHIP-B','Test B',true)
      RETURNING id`)).rows;
    let next = 0;
    async function coreRows(c: InstanceType<typeof Client>) {
      const memberId = (await c.query("INSERT INTO members (status) VALUES ('Aktif') RETURNING id")).rows[0].id as string;
      const voucherId = (await c.query(`INSERT INTO vouchers (code_hash,payment_confirmed_at)
        VALUES ($1,clock_timestamp()) RETURNING id`, [createHash("sha256").update(`synthetic-shipping-${++next}`).digest()]))
        .rows[0].id as string;
      await c.query(`INSERT INTO voucher_ownerships (voucher_id,owner_member_id,verification_ref)
        VALUES ($1,$2,'synthetic-test-proof')`, [voucherId, owner]);
      const orderId = (await c.query(`INSERT INTO orders (member_id,package_id,kind,status)
        VALUES ($1,$2,'REGISTRATION','created') RETURNING id`, [memberId, packages[0].id])).rows[0].id as string;
      const registrationId = (await c.query(`INSERT INTO registrations (member_id,order_id,voucher_id)
        VALUES ($1,$2,$3) RETURNING id`, [memberId, orderId, voucherId])).rows[0].id as string;
      await c.query(`INSERT INTO voucher_redemptions
        (voucher_id,registration_id,redeemed_by_member_id,owner_member_id) VALUES ($1,$2,$3,$4)`,
      [voucherId, registrationId, memberId, owner]);
      return { orderId, voucherId, memberId, registrationId };
    }
    await admin.query("BEGIN");
    const legacy = [await coreRows(admin), await coreRows(admin), await coreRows(admin)];
    await admin.query("COMMIT");
    const up = await migration("0007_p03f1_order_shipments.up.sql");
    const down = await migration("0007_p03f1_order_shipments.down.sql");
    const snapshots = { name: "Penerima Uji", phone: "test-phone-value",
      address: "Alamat Uji Lengkap\nRT/RW Uji, Kelurahan Uji, Kecamatan Uji\nKota Uji, Provinsi Uji, Kode Pos Uji" };
    type Source = typeof legacy[number];
    const ensure = (c: InstanceType<typeof Client>, source: Source, override: Partial<typeof snapshots> = {}) => {
      const value = { ...snapshots, ...override };
      return c.query("SELECT * FROM ensure_registration_shipment($1,$2,$3,$4,$5,$6)",
        [source.orderId, source.voucherId, value.name, value.phone, value.address, "test:registration-service"]);
    };
    const counts = async () => (await admin.query(`SELECT
      (SELECT count(*) FROM members) AS members, (SELECT count(*) FROM orders) AS orders,
      (SELECT count(*) FROM registrations) AS registrations, (SELECT count(*) FROM vouchers) AS vouchers,
      (SELECT count(*) FROM voucher_redemptions) AS redemptions,
      (SELECT count(*) FROM order_shipments) AS shipments, (SELECT count(*) FROM shipment_status_history) AS history`)).rows[0];
    async function connection(label: string) {
      const c = new Client({ connectionString: testUrl, options: `-c search_path=${schema}`,
        application_name: `${schema}_${label}`, statement_timeout: 10_000 });
      await c.connect(); clients.push(c); return c;
    }

    await t.test("up/down preserves legacy orders and does not invent recipient snapshots", async () => {
      await admin.query(up);
      assert.equal((await admin.query("SELECT count(*) AS n FROM order_shipments")).rows[0].n, "0");
      assert.equal((await admin.query("SELECT count(*) AS n FROM orders")).rows[0].n, "3");
      await admin.query(down);
      assert.equal((await admin.query("SELECT to_regclass('order_shipments') AS name")).rows[0].name, null);
      assert.equal((await admin.query("SELECT count(*) AS n FROM voucher_redemptions")).rows[0].n, "3");
      await admin.query(up);
    });

    await t.test("concurrent idempotent creation returns one detail/history without another sales order", async () => {
      const first = await connection("first"); const second = await connection("second");
      await first.query("BEGIN");
      const created = await ensure(first, legacy[0]);
      assert.equal(created.rows[0].replayed, false);
      const blocked = ensure(second, legacy[0]);
      // Verify contention on the parent order, not merely two sequential calls.
      const firstPid = (await first.query("SELECT pg_backend_pid() AS id")).rows[0].id;
      let waiting = false;
      for (const deadline = Date.now() + 5000; Date.now() < deadline;) {
        waiting = (await admin.query(`SELECT EXISTS (SELECT 1 FROM pg_stat_activity
          WHERE application_name=$1 AND $2=ANY(pg_blocking_pids(pid))) AS waiting`,
        [`${schema}_second`, firstPid])).rows[0].waiting;
        if (waiting) break;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      assert.ok(waiting);
      await first.query("COMMIT");
      assert.deepEqual((await blocked).rows[0], { order_id: legacy[0].orderId, replayed: true });
      assert.equal((await admin.query("SELECT count(*) AS n FROM orders")).rows[0].n, "3");
      assert.equal((await admin.query("SELECT count(*) AS n FROM order_shipments")).rows[0].n, "1");
      assert.equal((await admin.query("SELECT count(*) AS n FROM shipment_status_history")).rows[0].n, "1");
      const shipping = (await admin.query("SELECT * FROM order_shipments WHERE order_id=$1", [legacy[0].orderId])).rows[0];
      assert.equal(shipping.recipient_member_id, legacy[0].memberId);
      assert.notEqual(shipping.recipient_member_id, owner);
      assert.equal(shipping.package_id, packages[0].id);
      assert.equal(shipping.recipient_name, snapshots.name);
      assert.equal(shipping.recipient_phone, snapshots.phone);
      assert.equal(shipping.recipient_address_snapshot, snapshots.address);
      assert.equal(shipping.status, "Menunggu Proses");
      await assert.rejects(ensure(admin, legacy[0], { address: "Alamat Berbeda" }), /idempotency conflict/);
      assert.equal((await admin.query("SELECT recipient_address_snapshot FROM order_shipments WHERE order_id=$1",
        [legacy[0].orderId])).rows[0].recipient_address_snapshot, snapshots.address);
    });

    const insert = (source: Source, voucherId = source.voucherId, memberId = source.memberId, packageId = packages[0].id) =>
      admin.query(`INSERT INTO order_shipments (order_id,voucher_id,recipient_member_id,package_id,
        recipient_name,recipient_phone,recipient_address_snapshot,changed_by_ref)
        VALUES ($1,$2,$3,$4,$5,$6,$7,'test:actor')`,
      [source.orderId, voucherId, memberId, packageId, snapshots.name, snapshots.phone, snapshots.address]);
    await t.test("PK/unique/FKs reject duplicates and mismatched redeem, package, or recipient", async () => {
      await assert.rejects(insert(legacy[0]), /unique constraint/);
      await assert.rejects(insert(legacy[1], legacy[0].voucherId), /unique constraint/);
      await assert.rejects(insert(legacy[1], legacy[2].voucherId), /foreign key/);
      await assert.rejects(insert(legacy[1], legacy[1].voucherId, owner), /foreign key/);
      await assert.rejects(insert(legacy[1], legacy[1].voucherId, legacy[1].memberId, packages[1].id), /foreign key/);
      await assert.rejects(insert(legacy[1], "999999"), /foreign key/);
      await assert.rejects(admin.query("UPDATE orders SET package_id=$1 WHERE id=$2",
        [packages[1].id, legacy[0].orderId]), /foreign key/);
      const indexes = (await admin.query(`SELECT indexname FROM pg_indexes WHERE schemaname=$1
        AND tablename='order_shipments'`, [schema])).rows.map((r) => r.indexname);
      for (const name of ["order_shipments_pkey", "order_shipments_voucher_id_key", "order_shipments_queue_idx",
        "order_shipments_member_idx"]) assert.ok(indexes.includes(name));
    });

    await t.test("new redeem and shipping detail commit atomically with server status timestamps", async () => {
      const c = await connection("atomic");
      await c.query("BEGIN"); const source = await coreRows(c);
      await ensure(c, source); await c.query("COMMIT");
      const record = (await admin.query("SELECT created_at,updated_at FROM order_shipments WHERE order_id=$1", [source.orderId])).rows[0];
      assert.ok(record.created_at instanceof Date && record.updated_at instanceof Date);
      assert.equal((await admin.query("SELECT count(*) AS n FROM voucher_redemptions WHERE voucher_id=$1", [source.voucherId])).rows[0].n, "1");
      const before = await counts();
      await c.query("BEGIN"); await coreRows(c);
      await assert.rejects(c.query("COMMIT"), /requires one shipping order in the same transaction/);
      assert.deepEqual(await counts(), before);
      for (const empty of [{ name: " " }, { phone: "" }, { address: "\n " }]) {
        await c.query("BEGIN"); const invalid = await coreRows(c);
        await assert.rejects(ensure(c, invalid, empty), /check constraint/);
        await c.query("ROLLBACK"); assert.deepEqual(await counts(), before);
      }
    });

    await t.test("a failure after shipping insertion rolls back every new registration/shipping row", async () => {
      const c = await connection("rollback"); const before = await counts();
      await c.query("BEGIN"); const source = await coreRows(c); await ensure(c, source);
      await assert.rejects(c.query("SELECT 1/0"), /division by zero/);
      await c.query("ROLLBACK");
      assert.deepEqual(await counts(), before);
    });

    await t.test("status sequence and history stay separate from payment and voucher redemption", async () => {
      const source = legacy[0];
      const businessState = async () => (await admin.query(`SELECT o.status, v.code_hash, v.payment_confirmed_at,
        v.ownership_revision, d.redeemed_at, d.owner_member_id FROM orders o
        JOIN registrations r ON r.order_id=o.id JOIN vouchers v ON v.id=r.voucher_id
        JOIN voucher_redemptions d ON d.voucher_id=v.id WHERE o.id=$1`, [source.orderId])).rows[0];
      const before = await businessState();
      await assert.rejects(admin.query("UPDATE order_shipments SET status='Dikirim' WHERE order_id=$1", [source.orderId]), /Invalid shipping status/);
      await admin.query("UPDATE order_shipments SET status='Diproses',changed_by_ref='test:admin' WHERE order_id=$1", [source.orderId]);
      await assert.rejects(admin.query("UPDATE order_shipments SET status='Dikirim' WHERE order_id=$1", [source.orderId]), /check constraint/);
      await admin.query(`UPDATE order_shipments SET status='Dikirim',courier='Kurir Uji',tracking_number='test-tracking',
        changed_by_ref='test:admin' WHERE order_id=$1`, [source.orderId]);
      await admin.query("UPDATE order_shipments SET status='Selesai',changed_by_ref='test:admin' WHERE order_id=$1", [source.orderId]);
      await admin.query("UPDATE order_shipments SET status='Selesai' WHERE order_id=$1", [source.orderId]);
      const history = (await admin.query("SELECT from_status,to_status,changed_by_ref,changed_at FROM shipment_status_history WHERE order_id=$1 ORDER BY id",
        [source.orderId])).rows;
      assert.deepEqual(history.map((r) => r.to_status), ["Menunggu Proses", "Diproses", "Dikirim", "Selesai"]);
      assert.deepEqual(history.map((r) => r.from_status), [null, "Menunggu Proses", "Diproses", "Dikirim"]);
      assert.ok(history.every((r) => r.changed_at instanceof Date));
      await assert.rejects(admin.query("UPDATE order_shipments SET status='Diproses' WHERE order_id=$1", [source.orderId]), /Invalid shipping status/);
      await assert.rejects(admin.query("UPDATE order_shipments SET status='Gagal' WHERE order_id=$1", [source.orderId]), /Invalid shipping status/);
      assert.deepEqual(await businessState(), before);
      assert.equal((await ensure(admin, source)).rows[0].replayed, true);
      assert.equal((await admin.query("SELECT status FROM order_shipments WHERE order_id=$1", [source.orderId])).rows[0].status, "Selesai");
    });

    await t.test("recipient snapshots and generated status history cannot be overwritten or removed", async () => {
      await assert.rejects(admin.query("UPDATE order_shipments SET recipient_name='Changed' WHERE order_id=$1", [legacy[0].orderId]), /snapshot cannot be changed/);
      await assert.rejects(admin.query("UPDATE order_shipments SET recipient_address_snapshot='Changed' WHERE order_id=$1", [legacy[0].orderId]), /snapshot cannot be changed/);
      await assert.rejects(admin.query("DELETE FROM order_shipments WHERE order_id=$1", [legacy[0].orderId]), /cannot be deleted/);
      await assert.rejects(admin.query("UPDATE shipment_status_history SET changed_by_ref='forged'"), /generated and immutable/);
      await assert.rejects(admin.query("DELETE FROM shipment_status_history"), /generated and immutable/);
      await assert.rejects(admin.query(`INSERT INTO shipment_status_history (order_id,to_status,changed_by_ref)
        VALUES ($1,'Selesai','forged')`, [legacy[1].orderId]), /generated and immutable/);
    });

    await t.test("populated rollback refuses to discard shipping snapshots/history", async () => {
      const before = await counts();
      await assert.rejects(admin.query(down), /rollback refused/);
      await admin.query("ROLLBACK");
      assert.deepEqual(await counts(), before);
    });
  } finally {
    for (const c of clients) {
      await c.query("ROLLBACK").catch(() => {});
      await c.end();
    }
    if (schema) {
      await admin.query("ROLLBACK");
      await admin.query("SET search_path TO public");
      await admin.query(`DROP SCHEMA ${schema} CASCADE`);
    }
    await admin.end();
  }
});
