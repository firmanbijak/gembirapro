import { getPool } from "../member-api/postgres.ts";
import { getLoginRuntime } from "../auth/environment.ts";
import { createVoucherPurchaseService } from "./purchases.ts";
import { VoucherPurchaseError, unavailableCompanyPaymentAdapter } from "./purchase-primitives.ts";

// No gateway/provider has been selected. Environment flags cannot fabricate a
// verified payment. Do not publish a webhook or activate checkout from this factory.
export function getVoucherPurchaseRuntime() {
  const codeSecret = process.env.HEPIPRO_VOUCHER_CODE_SECRET;
  if (!codeSecret || Buffer.byteLength(codeSecret)<32) throw new VoucherPurchaseError("UNAVAILABLE");
  return createVoucherPurchaseService({ pool:getPool(),auth:getLoginRuntime().service,codeSecret,
    payments:unavailableCompanyPaymentAdapter });
}
