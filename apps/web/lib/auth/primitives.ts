import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from "node:crypto";

export class LoginError extends Error {
  readonly code: "INVALID_INPUT" | "UNAUTHORIZED" | "MFA_REQUIRED" | "RATE_LIMITED" | "UNAVAILABLE" | "FORBIDDEN";
  constructor(code: LoginError["code"]) { super(code); this.code = code; }
}
export const SESSION_COOKIE = "__Host-hepipro-session";
export const SESSION_AUDIENCE = "hepipro-member-api";
export const PRIMARY_AUDIENCE = "hepipro-primary-login";
export const digest = (value: string) => createHash("sha256").update(value).digest();
export const cookieFlags = { secure: true, httpOnly: true, sameSite: "strict", path: "/" } as const;
export type ServerCookie = { name: string; value: string; expires: Date; maxAge: number } & typeof cookieFlags;
export function sessionCookie(value: string, expires: Date): ServerCookie {
  return { name: SESSION_COOKIE, value, ...cookieFlags, expires, maxAge: Math.max(0, Math.floor((expires.getTime() - Date.now()) / 1000)) };
}
export const clearSessionCookie = () => sessionCookie("", new Date(0));
export function readSessionCookie(header: string | null): string | null {
  if (!header || header.length > 8192) return null;
  const entries = header.split(";").map((x) => x.trim()).filter((x) => x.startsWith(`${SESSION_COOKIE}=`));
  if (entries.length !== 1) return null;
  const value = entries[0].slice(SESSION_COOKIE.length + 1);
  return /^[0-9a-f-]{36}\.[A-Za-z0-9_-]{43}$/.test(value) ? value : null;
}
export function sessionParts(header: string | null) {
  const value = readSessionCookie(header);
  if (!value) throw new LoginError("UNAUTHORIZED");
  const [id] = value.split(".");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)) throw new LoginError("UNAUTHORIZED");
  return { id, value };
}
export function privateSessionJwt(secret: string, issuer: string, audience: string, claims: {
  sub: string; sid: string; exp: number; auth_time: number; amr: string[]; mfa_at?: number;
}): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({ ...claims, iss: issuer, aud: audience })).toString("base64url");
  const signature = createHmac("sha256", secret).update(`${header}.${payload}`).digest("base64url");
  return `Bearer ${header}.${payload}.${signature}`;
}
function cipherKey(secret: string) {
  return createHmac("sha256", secret).update("hepipro-login-mfa-context-v1").digest();
}
export function encryptContext(secret: string, sessionId: string, token: string): Buffer {
  const iv = randomBytes(12); const cipher = createCipheriv("aes-256-gcm", cipherKey(secret), iv);
  cipher.setAAD(Buffer.from(sessionId));
  const encrypted = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]);
}
export function decryptContext(secret: string, sessionId: string, value: Buffer): string {
  try {
    const cipher = createDecipheriv("aes-256-gcm", cipherKey(secret), value.subarray(0, 12));
    cipher.setAAD(Buffer.from(sessionId)); cipher.setAuthTag(value.subarray(12, 28));
    return Buffer.concat([cipher.update(value.subarray(28)), cipher.final()]).toString("utf8");
  } catch { throw new LoginError("UNAVAILABLE"); }
}
