import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { Pool } from "pg";
import {
  ConsentError, consentSubjectHash, recordConsent, validateConsentReference,
} from "../lib/registration/consent.ts";
import { handleRegistration } from "../lib/registration/http.ts";

test("consent validates subject, record identifier, and server policy version", () => {
  assert.equal(consentSubjectHash("test-issuer:subject-1").length, 64);
  assert.notEqual(consentSubjectHash("test-issuer:subject-1"), consentSubjectHash("test-issuer:subject-2"));
  assert.throws(() => consentSubjectHash(" "), ConsentError);
  assert.throws(() => consentSubjectHash("x".repeat(513)), ConsentError);
  const reference = { consentRecordId: randomUUID(), requiredConsentVersion: "test-v1" };
  assert.doesNotThrow(() => validateConsentReference(reference));
  for (const change of [
    { consentRecordId: "forged" }, { requiredConsentVersion: "" },
    { requiredConsentVersion: " test-v1" }, { requiredConsentVersion: "x".repeat(101) },
  ]) assert.throws(() => validateConsentReference({ ...reference, ...change }), ConsentError);
});

test("recording requires explicit acceptance before writing anything", async () => {
  let writes = 0;
  const pool = { async query() { writes++; throw new Error("must not write"); } } as unknown as Pool;
  for (const accepted of [false, undefined, "true", 1]) {
    await assert.rejects(recordConsent(pool, { verifiedSubjectRef: "test-issuer:subject-1",
      consentVersion: "test-v1", accepted: accepted as boolean }), ConsentError);
  }
  assert.equal(writes, 0);
});

test("browser cannot supply consent evidence, subject, version, or acceptance time", async () => {
  for (const injected of [
    { consentRecordId: randomUUID() }, { requiredConsentVersion: "test-v1" },
    { verifiedSubjectRef: "another-subject" }, { accepted: true }, { acceptedAt: "2000-01-01" },
    { ownerMemberId: "1" }, { voucherOwnerMemberId: "1" }, { voucherAuthorization: {} },
  ]) {
    const response = await handleRegistration(new Request("http://localhost/v1/membership/register-with-voucher", {
      method: "POST", headers: { "Idempotency-Key": "test-consent-request" },
      body: JSON.stringify({ sponsorCode: "HP001", packageCode: "REG-A",
        voucherCode: "test-voucher", ...injected }),
    }), {
      async verifyPrerequisites() { throw new Error("must not verify"); },
      async register() { throw new Error("must not register"); },
    });
    assert.equal(response.status, 400);
  }
});
