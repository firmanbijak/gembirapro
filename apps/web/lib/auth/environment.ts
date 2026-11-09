import { getPool } from "../member-api/postgres.ts";
import { verificationFromEnvironment } from "../verification/environment.ts";
import { createLoginService } from "./service.ts";
import { LoginError } from "./primitives.ts";

let cached: ReturnType<typeof createLoginService> | undefined;
export function getLoginRuntime() {
  const env = process.env;
  const required = (key: string) => { const value = env[key]; if (!value) throw new LoginError("UNAVAILABLE"); return value; };
  const integer = (key: string) => {
    const value = required(key); if (!/^[1-9][0-9]*$/.test(value)) throw new LoginError("UNAVAILABLE"); return Number(value);
  };
  const origin = required("HEPIPRO_AUTH_ORIGIN");
  try { const url = new URL(origin); if (url.protocol !== "https:" || url.origin !== origin) throw new Error(); }
  catch { throw new LoginError("UNAVAILABLE"); }
  if (!cached) {
    const pool = getPool();
    cached = createLoginService({ pool, secret: required("HEPIPRO_AUTH_SECRET"), issuer: required("HEPIPRO_AUTH_ISSUER"),
      rateSecret: required("HEPIPRO_VERIFICATION_FINGERPRINT_SECRET"),
      otp: verificationFromEnvironment(pool, env, "login_mfa"),
      policy: { sessionSeconds: integer("HEPIPRO_SESSION_SECONDS"), pendingSeconds: integer("HEPIPRO_LOGIN_PENDING_SECONDS"),
        freshMfaSeconds: integer("HEPIPRO_MFA_FRESH_SECONDS"), windowSeconds: integer("HEPIPRO_LOGIN_WINDOW_SECONDS"),
        accountLimit: integer("HEPIPRO_LOGIN_ACCOUNT_LIMIT"), globalLimit: integer("HEPIPRO_LOGIN_GLOBAL_LIMIT"),
        passwordMinLength: integer("HEPIPRO_PASSWORD_MIN_LENGTH") } });
  }
  return { service: cached, origin };
}
