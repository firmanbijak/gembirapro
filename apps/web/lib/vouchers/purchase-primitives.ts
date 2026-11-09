import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from "node:crypto";

export class VoucherPurchaseError extends Error {
  readonly code: "INVALID_INPUT" | "FORBIDDEN" | "MFA_REQUIRED" | "GROUP_UNAVAILABLE"
    | "IDEMPOTENCY_CONFLICT" | "PAYMENT_REJECTED" | "UNAVAILABLE";
  constructor(code: VoucherPurchaseError["code"]) { super(code); this.code = code; }
}
export type BuyerRole = "Member" | "Stokis" | "Master Stokis";
export type GroupInput = {
  code: string; buyerRole: BuyerRole; valueGroupRef: string; minimumVouchers: number;
  voucherQuantity: number; grossTotalIdr: string; rebateIdr: string; enabled: boolean; reason: string;
};
export const sha256 = (value: string) => createHash("sha256").update(value).digest();
export function validId(value: unknown): value is string {
  return typeof value === "string" && /^[1-9][0-9]{0,18}$/.test(value) && BigInt(value) <= BigInt("9223372036854775807");
}
export function validMoney(value: unknown): value is string {
  return typeof value === "string" && /^(0|[1-9][0-9]{0,18})$/.test(value) && BigInt(value) <= BigInt("9223372036854775807");
}
export const buyerRole = (value: string): value is BuyerRole => ["Member", "Stokis", "Master Stokis"].includes(value);
export function validateGroup(input: GroupInput): GroupInput {
  if (!input || !buyerRole(input.buyerRole) || !/^[A-Za-z0-9._:-]{1,100}$/.test(input.code)
      || typeof input.valueGroupRef !== "string" || !input.valueGroupRef.trim() || Buffer.byteLength(input.valueGroupRef) > 100
      || !Number.isSafeInteger(input.minimumVouchers) || input.minimumVouchers < 1
      || !Number.isSafeInteger(input.voucherQuantity) || input.voucherQuantity < input.minimumVouchers || input.voucherQuantity > 2147483647
      || !validMoney(input.grossTotalIdr) || !validMoney(input.rebateIdr)
      || BigInt(input.grossTotalIdr) <= BigInt(input.rebateIdr) || typeof input.enabled !== "boolean"
      || typeof input.reason !== "string" || !input.reason.trim() || Buffer.byteLength(input.reason) > 1000
      || input.valueGroupRef.includes("\0") || input.reason.includes("\0")) throw new VoucherPurchaseError("INVALID_INPUT");
  return Object.freeze({ ...input });
}
export type VerifiedCompanyPayment = Readonly<{
  provider: string; eventRef: string; transactionRef: string; orderId: string;
  amountIdr: string; currency: "IDR"; status: "PAID";
}>;
// Only a server-configured provider adapter may return this record after checking
// authenticity, merchant/company account, actual settlement, currency and order reference.
// A client flag, bank screenshot, transfer of VC, or unverified webhook is not evidence.
export type CompanyPaymentAdapter = {
  verify(notification: unknown, signal: AbortSignal): Promise<VerifiedCompanyPayment>;
};
export const unavailableCompanyPaymentAdapter: CompanyPaymentAdapter = Object.freeze({
  async verify(): Promise<VerifiedCompanyPayment> { throw new VoucherPurchaseError("UNAVAILABLE"); },
});
export function validatePayment(value: VerifiedCompanyPayment): VerifiedCompanyPayment {
  if (!value || !validId(value.orderId) || !validMoney(value.amountIdr) || value.amountIdr === "0"
      || value.status !== "PAID" || value.currency !== "IDR"
      || ![value.provider, value.eventRef, value.transactionRef].every((x) => typeof x === "string" && !!x.trim()
        && Buffer.byteLength(x) <= 200 && !/[\r\n\0]/.test(x)) || Buffer.byteLength(value.provider) > 100) {
    throw new VoucherPurchaseError("PAYMENT_REJECTED");
  }
  return Object.freeze({ provider: value.provider, eventRef: value.eventRef, transactionRef: value.transactionRef,
    orderId: value.orderId, amountIdr: value.amountIdr, currency: value.currency, status: value.status });
}
function codeKey(secret: string) {
  if (Buffer.byteLength(secret) < 32) throw new VoucherPurchaseError("UNAVAILABLE");
  return createHmac("sha256", secret).update("hepipro-voucher-code-encryption-v1").digest();
}
export function encryptVoucherCode(secret: string, voucherId: string, code: string): Buffer {
  const iv = randomBytes(12); const cipher = createCipheriv("aes-256-gcm", codeKey(secret), iv);
  cipher.setAAD(Buffer.from(voucherId));
  const ciphertext = Buffer.concat([cipher.update(code, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]);
}
export function decryptVoucherCode(secret: string, voucherId: string, ciphertext: Buffer): string {
  try {
    const decipher = createDecipheriv("aes-256-gcm", codeKey(secret), ciphertext.subarray(0, 12));
    decipher.setAAD(Buffer.from(voucherId)); decipher.setAuthTag(ciphertext.subarray(12, 28));
    return Buffer.concat([decipher.update(ciphertext.subarray(28)), decipher.final()]).toString("utf8");
  } catch { throw new VoucherPurchaseError("UNAVAILABLE"); }
}
