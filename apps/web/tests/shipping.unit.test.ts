import { dummyCredential } from "./helpers/verification.ts";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { Pool, PoolClient } from "pg";
import { ensureRegistrationShipment, ShippingValidationError, validateShippingRecipient,
  type ShippingRecipient } from "../lib/registration/shipping.ts";
import { registerWithVoucher } from "../lib/registration/registration.ts";
import { handleRegistration } from "../lib/registration/http.ts";
import { testRecipient } from "./helpers/shipping-recipient.ts";
import { testVoucherAuthorization } from "./helpers/member-authorization.ts";

test("recipient requires all three strings and preserves a separate immutable full-address snapshot", () => {
  const source = { name: ` ${testRecipient.name} `, phone: ` ${testRecipient.phone} `,
    address: `\n${testRecipient.address}\n` };
  const snapshot = validateShippingRecipient(source);
  assert.deepEqual(snapshot, testRecipient);
  assert.ok(Object.isFrozen(snapshot));
  source.address = "Changed later";
  assert.equal(snapshot.address, testRecipient.address);
  for (const bad of [null, undefined, [], {}, { name: "Name", phone: "1" },
    { ...testRecipient, name: " " }, { ...testRecipient, phone: null }, { ...testRecipient, phone: 123 },
    { ...testRecipient, address: "\n\t " }, { ...testRecipient, address: "abc\0def" },
    { ...testRecipient, ownerId: "1" }, { ...testRecipient, packageId: "1" }]) {
    assert.throws(() => validateShippingRecipient(bad), ShippingValidationError);
  }
});

test("incomplete recipient fails core validation before any database connection", async () => {
  let connections = 0;
  const pool = { async connect() { connections++; throw new Error("must not connect"); } } as unknown as Pool;
  for (const bad of [undefined, {}, { ...testRecipient, name: "" }, { ...testRecipient, address: " " }]) {
    await assert.rejects(registerWithVoucher(pool, { sponsorCode: "HP001", packageCode: "REG-A",
      voucherCode: "synthetic-voucher", idempotencyKey: "test-recipient-invalid",
      verifiedSubjectRef: "test:candidate", consentRecordId: randomUUID(), requiredConsentVersion: "test-v1",
      voucherAuthorization: testVoucherAuthorization("1"), verification: dummyCredential, recipient: bad as ShippingRecipient }), ShippingValidationError);
  }
  assert.equal(connections, 0);
});

test("shipping helper uses the registration client and existing order; SQL failures propagate", async () => {
  let calls = 0;
  const failure = new Error("synthetic insert failure");
  const client = { async query(sql: string, args: unknown[]) {
    calls++;
    assert.equal(sql, "SELECT * FROM ensure_registration_shipment($1,$2,$3,$4,$5,$6)");
    assert.deepEqual(args, ["10", "20", testRecipient.name, testRecipient.phone, testRecipient.address, "member:30"]);
    if (calls === 2) throw failure;
    return { rows: [{ order_id: "10", replayed: false }] };
  } } as unknown as PoolClient;
  const input = { orderId: "10", voucherId: "20", verification: dummyCredential, recipient: testRecipient, authorizedOwnerMemberId: "30" };
  await ensureRegistrationShipment(client, input);
  await assert.rejects(ensureRegistrationShipment(client, input), (error: unknown) => error === failure);
  assert.equal(calls, 2);
});

test("handler reports incomplete shipping data without exposing recipient details", async () => {
  const response = await handleRegistration(new Request("http://localhost/v1/membership/register-with-voucher", {
    method: "POST", headers: { "Idempotency-Key": "test-shipping-invalid" },
    body: JSON.stringify({ sponsorCode: "HP001", packageCode: "REG-A", voucherCode: "synthetic-voucher" }),
  }), {
    async verifyPrerequisites() { return { subjectRef: "test:candidate", consentRecordId: randomUUID(),
      requiredConsentVersion: "test-v1", voucherAuthorization: testVoucherAuthorization("1"), verification: dummyCredential, recipient: testRecipient }; },
    async register() { throw new ShippingValidationError(); },
  });
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: "Invalid request" });
});
