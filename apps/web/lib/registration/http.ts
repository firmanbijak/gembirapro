import type { RegistrationInput, RegistrationResult, TrustedRegistrationInput } from "./registration.ts";
import { RegistrationError, validateRegistrationInput } from "./registration.ts";
import { ConsentError } from "./consent.ts";
import type { ConsentReference } from "./consent.ts";
import type { VoucherUseAuthorization } from "./voucher-authorization.ts";
import { ShippingValidationError } from "./shipping.ts";
import type { ShippingRecipient } from "./shipping.ts";
import { VerificationError, type ProcessCredential } from "../verification/service.ts";

export class RegistrationPrerequisiteUnavailable extends Error {}

export type RegistrationHandlerDependencies = {
  verifyPrerequisites(input: RegistrationInput): Promise<ConsentReference & {
    subjectRef: string; voucherAuthorization: VoucherUseAuthorization; recipient: ShippingRecipient;
    verification: ProcessCredential;
  }>;
  register(input: TrustedRegistrationInput): Promise<RegistrationResult>;
};

function response(data: unknown, status: number): Response {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

async function readLimitedJson(request: Request): Promise<unknown> {
  if (!request.body) throw new RegistrationError("INVALID_INPUT");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 4096) throw new RegistrationError("INVALID_INPUT");
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new RegistrationError("INVALID_INPUT");
  }
}

export async function handleRegistration(
  request: Request,
  dependencies: RegistrationHandlerDependencies,
): Promise<Response> {
  try {
    const body = await readLimitedJson(request);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new RegistrationError("INVALID_INPUT");
    }
    const fields = body as Record<string, unknown>;
    if (Object.keys(fields).sort().join(",") !== "packageCode,sponsorCode,voucherCode"
        || typeof fields.sponsorCode !== "string"
        || typeof fields.packageCode !== "string"
        || typeof fields.voucherCode !== "string") {
      throw new RegistrationError("INVALID_INPUT");
    }
    const input = validateRegistrationInput({
      sponsorCode: fields.sponsorCode,
      packageCode: fields.packageCode,
      voucherCode: fields.voucherCode,
      idempotencyKey: request.headers.get("idempotency-key") ?? "",
    });
    const verified = await dependencies.verifyPrerequisites(input);
    if (!verified?.subjectRef) throw new RegistrationPrerequisiteUnavailable();
    const result = await dependencies.register({ ...input, verifiedSubjectRef: verified.subjectRef,
      consentRecordId: verified.consentRecordId, requiredConsentVersion: verified.requiredConsentVersion,
      voucherAuthorization: verified.voucherAuthorization, recipient: verified.recipient,
      verification: verified.verification });
    return response({ memberCode: result.memberCode, registrationId: result.registrationId },
      result.replayed ? 200 : 201);
  } catch (error) {
    if (error instanceof RegistrationPrerequisiteUnavailable) {
      return response({ error: "Registration unavailable" }, 503);
    }
    if (error instanceof ConsentError || error instanceof VerificationError) {
      return response({ error: "Registration unavailable" }, 422);
    }
    if (error instanceof ShippingValidationError) return response({ error: "Invalid request" }, 400);
    if (error instanceof RegistrationError) {
      if (error.code === "INVALID_INPUT") return response({ error: "Invalid request" }, 400);
      if (error.code === "IDEMPOTENCY_CONFLICT") {
        return response({ error: "Idempotency conflict" }, 409);
      }
      return response({ error: "Registration unavailable" }, 422);
    }
    return response({ error: "Service unavailable" }, 503);
  }
}
