import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import type { Pool } from "pg";
import { normalizeContact, validatePolicy, VerificationError, validateCredential, createVerificationService } from "../lib/verification/service.ts";
import { verificationFromEnvironment, unavailableWhatsAppAdapter } from "../lib/verification/environment.ts";
import { registerWithVoucher } from "../lib/registration/registration.ts";
import { dummyCredential, testPolicy } from "./helpers/verification.ts";
import { testVoucherAuthorization } from "./helpers/member-authorization.ts";
import { testRecipient } from "./helpers/shipping-recipient.ts";

test("contact validation rejects SMTP injection, preserves local-part identity and uses E.164 for WhatsApp", () => {
  assert.equal(normalizeContact("email", "Test@EXAMPLE.TEST"), "Test@example.test");
  assert.equal(normalizeContact("whatsapp", "+6281234567890"), "+6281234567890");
  for (const email of ["a@example.test\r\nBcc: evil@example.test", "<a@example.test>", "a b@example.test", " a@example.test", "a@example.test\0", "a"]) {
    assert.throws(() => normalizeContact("email", email), VerificationError);
  }
  assert.throws(() => normalizeContact("whatsapp", "0812345"), VerificationError);
});
test("missing policy/secrets/SMTP configuration cannot silently create verification", async () => {
  validatePolicy(testPolicy);
  for (const changed of [{ maxAttempts: 0 }, { digits: 3 }, { otpSeconds: 999999 }, { deliveryTimeoutMs: 60000 }]) {
    assert.throws(() => validatePolicy({ ...testPolicy, ...changed }), VerificationError);
  }
  assert.throws(() => verificationFromEnvironment({} as Pool, {}), VerificationError);
  await assert.rejects(unavailableWhatsAppAdapter.send({ destination: "+6281234567890", code: "123456",
    challengeId: "test", signal: new AbortController().signal }), VerificationError);
  const never = { async send() { throw new Error("must not send"); } };
  assert.throws(() => createVerificationService({ pool: {} as Pool, policy: testPolicy, otpSecret: "short",
    fingerprintSecret: randomBytes(40).toString("hex"), email: never, whatsapp: never, adminAuth: { secret: "", issuer: "" } }), VerificationError);
});
test("process IDs or browser verified flags alone cannot authorize core registration", async () => {
  for (const bad of [undefined, {}, { processId: dummyCredential.processId }, { ...dummyCredential, token: "" }]) {
    assert.throws(() => validateCredential(bad as typeof dummyCredential), VerificationError);
  }
  let connections = 0;
  const pool = { async connect() { connections++; throw new Error("must not connect"); } } as unknown as Pool;
  await assert.rejects(registerWithVoucher(pool, { sponsorCode: "HP001", packageCode: "REG-A", voucherCode: "test-voucher",
    idempotencyKey: "verification-missing", verifiedSubjectRef: "test:candidate", consentRecordId: "2e16e514-66ca-46d8-976e-d8e24b9a26b1",
    requiredConsentVersion: "test-v1", voucherAuthorization: testVoucherAuthorization("1"), recipient: testRecipient,
    verification: undefined as unknown as typeof dummyCredential }), VerificationError);
  assert.equal(connections, 0);
});
