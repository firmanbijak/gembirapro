import { AuthError } from "../member-api/auth.ts";
import { VerificationError } from "../verification/service.ts";
import { TrustedDeviceError } from "../mfa/trusted-devices.ts";
import { PasswordCapacityError } from "./passwords.ts";
import { LoginError, clearSessionCookie, type ServerCookie } from "./primitives.ts";
import type { createLoginService } from "./service.ts";

export type AuthAction = "login" | "sendMfa" | "verifyMfa" | "logout" | "session" | "trustedPolicy" | "revokeDevice" | "mfaSettings";
type Runtime = { service: ReturnType<typeof createLoginService>; origin: string };
function serialize(cookie: ServerCookie): string {
  return `${cookie.name}=${cookie.value}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${cookie.maxAge}; Expires=${cookie.expires.toUTCString()}`;
}
function json(value: unknown, status = 200, cookies: ServerCookie[] = []): Response {
  const response = Response.json(value, { status, headers: { "Cache-Control": "no-store", "Vary": "Cookie" } });
  for (const cookie of cookies) response.headers.append("Set-Cookie", serialize(cookie));
  return response;
}
async function body(request: Request): Promise<Record<string, unknown>> {
  if (!request.body || !request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) throw new LoginError("INVALID_INPUT");
  const reader = request.body.getReader(); const parts: Uint8Array[] = []; let length = 0;
  try {
    for (;;) {
      const read = await reader.read(); if (read.done) break;
      length += read.value.length;
      if (length > 8192) { await reader.cancel(); throw new LoginError("INVALID_INPUT"); }
      parts.push(read.value);
    }
  } finally { reader.releaseLock(); }
  try {
    const parsed: unknown = JSON.parse(Buffer.concat(parts).toString("utf8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
    return parsed as Record<string, unknown>;
  } catch { throw new LoginError("INVALID_INPUT"); }
}
function shape(value: Record<string, unknown>, keys: string[]): void {
  if (Object.keys(value).sort().join(",") !== keys.sort().join(",")) throw new LoginError("INVALID_INPUT");
}
export function authError(error: unknown): Response {
  if (error instanceof AuthError) return json({ error: "Unauthorized" }, 401);
  if (error instanceof LoginError) {
    const status = { INVALID_INPUT: 400, UNAUTHORIZED: 401, MFA_REQUIRED: 403, RATE_LIMITED: 429, UNAVAILABLE: 503, FORBIDDEN: 403 }[error.code];
    return json({ error: status === 401 ? "Unauthorized" : status === 403 ? "Verification required" : status === 429 ? "Too many attempts" : status === 400 ? "Invalid request" : "Service unavailable" }, status);
  }
  if (error instanceof VerificationError) return json({ error: "Verification unavailable" }, error.code === "RATE_LIMITED" ? 429 : error.code === "UNAVAILABLE" ? 503 : 422);
  if (error instanceof TrustedDeviceError) return json({ error: "Verification required" }, error.code === "INVALID_INPUT" ? 400 : 403);
  if (error instanceof PasswordCapacityError) return json({ error: "Service busy" }, 503);
  return json({ error: "Service unavailable" }, 503);
}
export async function handleAuth(request: Request, action: AuthAction, getRuntime: () => Runtime): Promise<Response> {
  try {
    const { service, origin } = getRuntime(); const cookie = request.headers.get("cookie");
    if (action === "session") {
      if (request.method !== "GET") return json({ error: "Method not allowed" }, 405);
      return json(await service.authenticate(cookie));
    }
    if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
    if (request.headers.get("origin") !== origin || request.headers.get("sec-fetch-site") === "cross-site") throw new LoginError("FORBIDDEN");
    const fields = await body(request);
    if (action === "login") {
      shape(fields, ["email", "password"]);
      if (typeof fields.email !== "string" || typeof fields.password !== "string") throw new LoginError("INVALID_INPUT");
      const result = await service.login({ email: fields.email, password: fields.password }, cookie);
      return json({ state: result.state }, 200, [result.cookie]);
    }
    if (action === "verifyMfa") {
      shape(fields, ["challengeId", "code", "rememberDevice"]);
      if (typeof fields.challengeId !== "string" || typeof fields.code !== "string" || typeof fields.rememberDevice !== "boolean") throw new LoginError("INVALID_INPUT");
      const result = await service.verifyMfa(cookie, { challengeId: fields.challengeId, code: fields.code, rememberDevice: fields.rememberDevice });
      return json({ state: result.state }, 200, [result.cookie, ...(result.deviceCookie ? [result.deviceCookie] : [])]);
    }
    if (action === "trustedPolicy") {
      shape(fields, ["enabled", "validityDays", "reason"]);
      if (typeof fields.enabled !== "boolean" || ![7, 30, 90].includes(fields.validityDays as number) || typeof fields.reason !== "string") throw new LoginError("INVALID_INPUT");
      return json(await service.updateTrustedPolicy(cookie, { enabled: fields.enabled, validityDays: fields.validityDays as 7 | 30 | 90, reason: fields.reason }));
    }
    if (action === "revokeDevice") {
      shape(fields, ["deviceId", "reason"]);
      if (typeof fields.deviceId !== "string" || typeof fields.reason !== "string") throw new LoginError("INVALID_INPUT");
      return json(await service.revokeTrustedDevice(cookie, fields.deviceId, fields.reason));
    }
    if (action === "mfaSettings") {
      shape(fields, ["memberId", "enabled", "reason"]);
      if (typeof fields.memberId !== "string" || typeof fields.enabled !== "boolean" || typeof fields.reason !== "string") throw new LoginError("INVALID_INPUT");
      await service.setMfaEnabled(cookie, fields.memberId, fields.enabled, fields.reason); return json({ updated: true });
    }
    shape(fields, []);
    if (action === "sendMfa") return json(await service.sendMfa(cookie));
    await service.logout(cookie); return json({ loggedOut: true }, 200, [clearSessionCookie()]);
  } catch (error) { return authError(error); }
}
