import assert from "node:assert/strict";
import test from "node:test";
import type { Pool } from "pg";
import { transferVouchers, validateVoucherTransfer } from "../lib/vouchers/transfers.ts";

const input = { senderMemberId: "1", recipientMemberId: "2", voucherIds: ["3", "4"],
  idempotencyKey: "test-transfer-001" };

test("transfer validates internal bigint IDs without numeric precision loss", () => {
  assert.doesNotThrow(() => validateVoucherTransfer(input));
  assert.doesNotThrow(() => validateVoucherTransfer({ ...input, voucherIds: ["9223372036854775807"] }));
  for (const changes of [
    { senderMemberId: "0" }, { senderMemberId: "HP001" }, { recipientMemberId: "1" },
    { voucherIds: [] }, { voucherIds: ["3", "3"] }, { voucherIds: ["03"] },
    { voucherIds: ["9223372036854775808"] }, { voucherIds: ["3); DROP TABLE vouchers"] },
    { idempotencyKey: "short" },
  ]) assert.throws(() => validateVoucherTransfer({ ...input, ...changes }), /Invalid voucher transfer input/);
});

test("internal transfer uses one parameterized statement and stores only a hash of the retry key", async () => {
  let calls = 0;
  const pool = { async query(sql: string, args: unknown[]) {
    calls++;
    assert.equal(sql, "SELECT * FROM transfer_owned_vouchers($1, $2, $3::bigint[], $4)");
    assert.deepEqual(args.slice(0, 3), ["1", "2", ["3", "4"]]);
    assert.ok(Buffer.isBuffer(args[3]) && args[3].length === 32);
    assert.ok(!JSON.stringify(args).includes(input.idempotencyKey));
    return { rows: [{ batch_id: "10", replayed: false }] };
  } } as unknown as Pool;
  assert.deepEqual(await transferVouchers(pool, input), { batchId: "10", replayed: false });
  assert.equal(calls, 1);
  await assert.rejects(transferVouchers(pool, { ...input, voucherIds: [] }), /Invalid voucher transfer input/);
  assert.equal(calls, 1);
});
