import { dummyCredential } from "./helpers/verification.ts";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { Pool } from "pg";
import { AuthError } from "../lib/member-api/auth.ts";
import { registerWithVoucher } from "../lib/registration/registration.ts";
import {
  authorizeMemberVoucherUse, authorizedVoucherOwner, type VoucherUseAuthorization,
} from "../lib/registration/voucher-authorization.ts";
import { signedTestMemberToken, testAuthOptions, testVoucherAuthorization } from "./helpers/member-authorization.ts";
import { testRecipient } from "./helpers/shipping-recipient.ts";

test("voucher authorization requires a signed member identity from server configuration", () => {
  const token = signedTestMemberToken("42");
  assert.equal(authorizedVoucherOwner(authorizeMemberVoucherUse(token, testAuthOptions)), "42");
  for (const value of [null, token.slice(0, -2) + "xx", signedTestMemberToken("42", { exp: 1 }),
    signedTestMemberToken("42", { aud: "wrong-audience" }), signedTestMemberToken("42", { iss: "wrong-issuer" }),
    signedTestMemberToken("9223372036854775808")]) {
    assert.throws(() => authorizeMemberVoucherUse(value, testAuthOptions), AuthError);
  }
  assert.throws(() => authorizeMemberVoucherUse(token, { ...testAuthOptions, secret: "x".repeat(48) }), AuthError);
  assert.throws(() => authorizeMemberVoucherUse(signedTestMemberToken("42", { exp: 1 }),
    { ...testAuthOptions, nowSeconds: 0 } as typeof testAuthOptions), AuthError);
});

test("owner IDs and serialized/cloned capabilities cannot authorize registration or touch the database", async () => {
  const capability = testVoucherAuthorization("42");
  assert.equal(Object.isFrozen(capability), true);
  assert.equal(JSON.stringify(capability), "{}");
  let connections = 0;
  const pool = { async connect() { connections++; throw new Error("must not connect"); } } as unknown as Pool;
  for (const fake of [undefined, "42", { ownerMemberId: "42" }, JSON.parse(JSON.stringify(capability)), { ...capability }]) {
    await assert.rejects(registerWithVoucher(pool, { sponsorCode: "HP001", packageCode: "REG-A",
      voucherCode: "synthetic-test-voucher", idempotencyKey: "test-no-authorization",
      verifiedSubjectRef: "test:candidate", consentRecordId: randomUUID(), requiredConsentVersion: "test-v1",
      voucherAuthorization: fake as VoucherUseAuthorization, verification: dummyCredential, recipient: testRecipient }), AuthError);
  }
  assert.equal(connections, 0);
});
