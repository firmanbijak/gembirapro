import type { Pool } from "pg";
import { createVerificationService, VerificationError, type OtpAdapter, type VerificationPolicy } from "./service.ts";
import { createSmtpEmailAdapter } from "./smtp.ts";

// A provider not configured must fail. Never synthesize a delivery receipt or OTP.
export const unavailableWhatsAppAdapter: OtpAdapter = {
  async send() { throw new VerificationError("UNAVAILABLE"); },
};
export function verificationFromEnvironment(pool: Pool, env: Readonly<Record<string, string | undefined>> = process.env,
  purpose: "registration" | "login_mfa" | "crm_capture" = "registration") {
  const required = (key: string) => {
    const value = env[key]; if (!value) throw new VerificationError("UNAVAILABLE"); return value;
  };
  const integer = (key: string) => {
    const value = required(key);
    if (!/^[1-9][0-9]*$/.test(value)) throw new VerificationError("UNAVAILABLE");
    return Number(value);
  };
  const policy: VerificationPolicy = {
    digits: integer("HEPIPRO_OTP_DIGITS"), processSeconds: integer("HEPIPRO_VERIFICATION_PROCESS_SECONDS"),
    otpSeconds: integer("HEPIPRO_OTP_SECONDS"), proofSeconds: integer("HEPIPRO_OTP_PROOF_SECONDS"),
    manualProofSeconds: integer("HEPIPRO_MANUAL_PROOF_SECONDS"), maxAttempts: integer("HEPIPRO_OTP_MAX_ATTEMPTS"),
    cooldownSeconds: integer("HEPIPRO_OTP_COOLDOWN_SECONDS"), windowSeconds: integer("HEPIPRO_OTP_WINDOW_SECONDS"),
    sendLimit: integer("HEPIPRO_OTP_SEND_LIMIT"), verifyLimit: integer("HEPIPRO_OTP_VERIFY_LIMIT"),
    deliveryTimeoutMs: integer("HEPIPRO_SMTP_TIMEOUT_MS"),
  };
  const smtpMode = env.HEPIPRO_SMTP_MODE;
  if (smtpMode && smtpMode !== "tls" && smtpMode !== "starttls") throw new VerificationError("UNAVAILABLE");
  // Manual review remains usable if SMTP is absent; attempted OTP sends fail closed.
  const email: OtpAdapter = env.HEPIPRO_SMTP_HOST ? createSmtpEmailAdapter({
    host: required("HEPIPRO_SMTP_HOST"), port: integer("HEPIPRO_SMTP_PORT"), mode: smtpMode === "starttls" ? "starttls" : "tls",
    username: required("HEPIPRO_SMTP_USER"), password: required("HEPIPRO_SMTP_PASSWORD"),
    from: required("HEPIPRO_SMTP_FROM"), timeoutMs: policy.deliveryTimeoutMs,
  }) : { async send() { throw new VerificationError("UNAVAILABLE"); } };
  return createVerificationService({ pool, policy, purpose, email, whatsapp: unavailableWhatsAppAdapter,
    otpSecret: required("HEPIPRO_OTP_SECRET"), fingerprintSecret: required("HEPIPRO_VERIFICATION_FINGERPRINT_SECRET"),
    adminAuth: { secret: purpose === "registration" ? required("HEPIPRO_SUPERADMIN_AUTH_SECRET") : "", issuer: required("HEPIPRO_AUTH_ISSUER") },
  });
}
