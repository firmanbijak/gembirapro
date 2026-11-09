import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { validateGroup, validatePayment, encryptVoucherCode, decryptVoucherCode, sha256,
  unavailableCompanyPaymentAdapter, VoucherPurchaseError, type GroupInput } from "../lib/vouchers/purchase-primitives.ts";

// Amounts and roles below are synthetic test vectors, never catalog defaults.
const group: GroupInput = { code:"TEST-ONLY",buyerRole:"Member",valueGroupRef:"test-equivalence",
  minimumVouchers:2,voucherQuantity:3,grossTotalIdr:"300000",rebateIdr:"10000",enabled:true,reason:"Synthetic test" };
test("explicit group configuration requires exact integers, roles, minimum and explicit rebate", () => {
  assert.equal(validateGroup(group).voucherQuantity,3);
  for (const invalid of [{ ...group,buyerRole:"Admin" },{ ...group,voucherQuantity:1 },{ ...group,grossTotalIdr:"1e9" },
    { ...group,grossTotalIdr:"9223372036854775808" },{ ...group,rebateIdr:"300001" },{ ...group,rebateIdr:undefined },
    { ...group,reason:"" },{ ...group,minimumVouchers:0 },{ ...group,valueGroupRef:"" }]) {
    assert.throws(()=>validateGroup(invalid as GroupInput),VoucherPurchaseError);
  }
});
test("payment shape never accepts unconfirmed, foreign currency, fractional or mismatched references", () => {
  const proof={ provider:"synthetic-only",eventRef:"e",transactionRef:"t",orderId:"1",amountIdr:"100",currency:"IDR",status:"PAID" } as const;
  assert.equal(validatePayment(proof).orderId,"1");
  for(const invalid of [{ ...proof,status:"PENDING" },{ ...proof,currency:"USD" },{ ...proof,amountIdr:"1.5" },
    { ...proof,amountIdr:"0" },{ ...proof,provider:"x\r\ny" },{ ...proof,orderId:"0" }]) {
    assert.throws(()=>validatePayment(invalid as typeof proof),VoucherPurchaseError);
  }
});
test("default adapter rejects browser verified flags and never attests any payment", async () => {
  await assert.rejects(unavailableCompanyPaymentAdapter.verify({ verified:true,status:"PAID" },new AbortController().signal),
    (e:unknown)=>e instanceof VoucherPurchaseError && e.code === "UNAVAILABLE");
});
test("VC codes remain hashed and encrypted; ciphertext is bound to voucher and key", () => {
  const secret=randomBytes(48).toString("hex");const code=randomBytes(32).toString("base64url");
  const a=encryptVoucherCode(secret,"1",code);const b=encryptVoucherCode(secret,"1",code);
  assert.equal(a.length,71);assert.notDeepEqual(a,b);assert.equal(a.includes(Buffer.from(code)),false);
  assert.equal(sha256(code).length,32);assert.equal(decryptVoucherCode(secret,"1",a),code);
  assert.throws(()=>decryptVoucherCode(secret,"2",a),VoucherPurchaseError);
  assert.throws(()=>decryptVoucherCode(randomBytes(48).toString("hex"),"1",a),VoucherPurchaseError);
  const changed=Buffer.from(a);changed[30]^=1;assert.throws(()=>decryptVoucherCode(secret,"1",changed),VoucherPurchaseError);
});
