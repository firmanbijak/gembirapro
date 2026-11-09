import { createHash } from "node:crypto";
import type { Pool, PoolClient } from "pg";

export type VoucherTransferInput = {
  senderMemberId: string;
  recipientMemberId: string;
  voucherIds: string[];
  idempotencyKey: string;
};

export function validateVoucherTransfer(input: VoucherTransferInput): void {
  const validId = (id: unknown): id is string => typeof id === "string"
    && /^[1-9][0-9]{0,18}$/.test(id) && BigInt(id) <= BigInt("9223372036854775807");
  if (!validId(input.senderMemberId) || !validId(input.recipientMemberId)
      || input.senderMemberId === input.recipientMemberId
      || !Array.isArray(input.voucherIds) || input.voucherIds.length === 0
      || !input.voucherIds.every(validId) || new Set(input.voucherIds).size !== input.voucherIds.length
      || typeof input.idempotencyKey !== "string" || !/^[A-Za-z0-9._:-]{8,128}$/.test(input.idempotencyKey)) {
    throw new Error("Invalid voucher transfer input");
  }
}

// Internal server function. senderMemberId must come from verified authentication,
// not a browser claim. IDs are internal DB IDs, never voucher codes or payments.
export async function transferVouchers(pool: Pool, input: VoucherTransferInput, client?: PoolClient) {
  validateVoucherTransfer(input);
  const keyHash = createHash("sha256").update(input.idempotencyKey).digest();
  // One PostgreSQL statement is an atomic transaction, including the deferred
  // completeness check. SQL canonicalizes the unordered set of voucher IDs.
  const result = await (client ?? pool).query<{ batch_id: string; replayed: boolean }>(
    "SELECT * FROM transfer_owned_vouchers($1, $2, $3::bigint[], $4)",
    [input.senderMemberId, input.recipientMemberId, input.voucherIds, keyHash],
  );
  return { batchId: result.rows[0].batch_id, replayed: result.rows[0].replayed };
}
