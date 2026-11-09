import { dummyCredential } from "./helpers/verification.ts";
import assert from "node:assert/strict";
import test from "node:test";
import {
  handleRegistration,
  RegistrationPrerequisiteUnavailable,
} from "../lib/registration/http.ts";
import { RegistrationError, validateRegistrationInput } from "../lib/registration/registration.ts";
import { testVoucherAuthorization } from "./helpers/member-authorization.ts";
import { testRecipient } from "./helpers/shipping-recipient.ts";

const body = {
  sponsorCode: "HP001",
  packageCode: "REG-A",
  voucherCode: "test-secret-voucher-code",
};

function request(value: unknown = body, key = "request-0001") {
  return new Request("http://localhost/v1/membership/register-with-voucher", {
    method: "POST",
    headers: { "Idempotency-Key": key, "Content-Type": "application/json" },
    body: JSON.stringify(value),
  });
}

test("registration input accepts a sponsor code but rejects untrusted shape", () => {
  assert.equal(validateRegistrationInput({ ...body, idempotencyKey: "request-0001" }).sponsorCode, "HP001");
  assert.throws(() => validateRegistrationInput({ ...body, sponsorCode: "HP1 OR 1=1",
    idempotencyKey: "request-0001" }), RegistrationError);
  assert.throws(() => validateRegistrationInput({ ...body,
    idempotencyKey: "x" }), RegistrationError);
});

test("public route fails closed when trusted prerequisites are unavailable", async () => {
  let called = false;
  const result = await handleRegistration(request(), {
    async verifyPrerequisites() { throw new RegistrationPrerequisiteUnavailable(); },
    async register() { called = true; throw new Error("must not run"); },
  });
  assert.equal(result.status, 503);
  assert.equal(result.headers.get("cache-control"), "no-store");
  assert.equal(called, false);
  assert.equal((await result.text()).includes(body.voucherCode), false);
});

test("handler reports new result, replay, conflict, and malformed input", async () => {
  const verified = async () => ({ subjectRef: "test-verified-subject",
    consentRecordId: "d5e5d0c1-bbcd-440d-a4d6-d9fa03727915", requiredConsentVersion: "test-v1",
    voucherAuthorization: testVoucherAuthorization("1"), verification: dummyCredential, recipient: testRecipient });
  const created = await handleRegistration(request(), {
    verifyPrerequisites: verified,
    async register() { return { memberCode: "HP002", registrationId: "10", replayed: false }; },
  });
  assert.equal(created.status, 201);
  assert.deepEqual(await created.json(), { memberCode: "HP002", registrationId: "10" });

  const replay = await handleRegistration(request(), {
    verifyPrerequisites: verified,
    async register() { return { memberCode: "HP002", registrationId: "10", replayed: true }; },
  });
  assert.equal(replay.status, 200);

  const conflict = await handleRegistration(request(), {
    verifyPrerequisites: verified,
    async register() { throw new RegistrationError("IDEMPOTENCY_CONFLICT"); },
  });
  assert.equal(conflict.status, 409);

  const invalid = await handleRegistration(request({ ...body, memberId: 99 }), {
    verifyPrerequisites: verified,
    async register() { throw new Error("must not run"); },
  });
  assert.equal(invalid.status, 400);
});
