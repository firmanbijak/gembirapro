// Synthetic delivery ONLY in test fixtures. Production factory always uses SMTP.
import { randomBytes } from "node:crypto";
import type { Pool } from "pg";
import { createVerificationService, type OtpAdapter, type ProcessCredential,
  type VerificationPolicy } from "../../lib/verification/service.ts";
import { registerWithVoucher, type TrustedRegistrationInput } from "../../lib/registration/registration.ts";
import { testAuthOptions } from "./member-authorization.ts";

export const testPolicy: VerificationPolicy = { digits: 6, processSeconds: 3600, otpSeconds: 300,
  proofSeconds: 600, manualProofSeconds: 600, maxAttempts: 3, cooldownSeconds: 30,
  windowSeconds: 900, sendLimit: 1000, verifyLimit: 1000, deliveryTimeoutMs: 2000 };
export const dummyCredential: ProcessCredential = { processId: "2e16e514-66ca-46d8-976e-d8e24b9a26b1", token: "a".repeat(43) };
export function verificationFixture(pool: Pool, policy: Partial<VerificationPolicy> = {}, adapter?: OtpAdapter) {
  const messages: { destination: string; code: string; challengeId: string }[] = [];
  const email: OtpAdapter = adapter ?? { async send(input) {
    messages.push({ destination: input.destination, code: input.code, challengeId: input.challengeId });
  } };
  const service = createVerificationService({ pool, policy: { ...testPolicy, ...policy },
    otpSecret: randomBytes(48).toString("hex"), fingerprintSecret: randomBytes(48).toString("hex"),
    email, whatsapp: { async send() { throw new Error("No test WhatsApp provider"); } }, adminAuth: testAuthOptions });
  return { service, messages };
}

// Existing regression cases focus on VC, consent or shipping. Obtain real service
// proofs using a test delivery adapter, rather than bypassing verification in core.
const fixtures = new WeakMap<Pool, ReturnType<typeof verificationFixture>>();
const credentials = new WeakMap<Pool, Map<string, Promise<ProcessCredential>>>();
export async function registerVerifiedForTest(pool: Pool,
  input: Omit<TrustedRegistrationInput, "verification"> & { verification?: ProcessCredential }) {
  if (input.verification) return registerWithVoucher(pool, input as TrustedRegistrationInput);
  let fixture = fixtures.get(pool);
  if (!fixture) { fixture = verificationFixture(pool); fixtures.set(pool, fixture); }
  let cache = credentials.get(pool);
  if (!cache) { cache = new Map(); credentials.set(pool, cache); }
  let promise = cache.get(input.voucherCode);
  if (!promise) {
    const current = fixture;
    promise = (async () => {
      const destination = `${randomBytes(8).toString("hex")}@example.test`;
      const process = await current.service.createProcess({ email: destination, subjectRef: input.verifiedSubjectRef, ip: "127.0.0.1" });
      const sent = await current.service.sendOtp(process, { channel: "email", destination, ip: "127.0.0.1" });
      const code = current.messages.find((message) => message.challengeId === sent.challengeId)!.code;
      await current.service.verifyOtp(process, { ...sent, code, ip: "127.0.0.1" });
      return process;
    })();
    cache.set(input.voucherCode, promise);
  }
  return registerWithVoucher(pool, { ...input, verification: await promise });
}
