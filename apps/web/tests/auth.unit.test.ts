import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import test from "node:test";
import { hashPassword, verifyPassword, validPasswordInput } from "../lib/auth/passwords.ts";
import { digest, sessionCookie, readSessionCookie, SESSION_COOKIE, encryptContext, decryptContext } from "../lib/auth/primitives.ts";
import { handleAuth } from "../lib/auth/http.ts";
import type { createLoginService } from "../lib/auth/service.ts";

test("password hashing uses independent random salts, memory-hard scrypt and constant-time verifier", async () => {
  const password = "synthetic-test-password-long";
  const a = await hashPassword(password); const b = await hashPassword(password);
  assert.notEqual(a, b); assert.ok(a.startsWith("scrypt$131072$8$1$")); assert.equal(a.includes(password), false);
  assert.equal(await verifyPassword(password, a), true);
  assert.equal(await verifyPassword("wrong-password", a), false);
  assert.equal(await verifyPassword(password, null), false);
  assert.equal(await verifyPassword(password, "malformed-hash"), false);
  assert.equal(validPasswordInput("x".repeat(1025)), false);
});
test("session cookie is opaque, secure, unique and rejects duplicate or malformed cookies", () => {
  const value = `${randomUUID()}.${randomBytes(32).toString("base64url")}`;
  const cookie = sessionCookie(value, new Date(Date.now()+60000));
  assert.equal(cookie.secure, true); assert.equal(cookie.httpOnly, true); assert.equal(cookie.sameSite, "strict");
  assert.equal("domain" in cookie, false); assert.equal(digest(value).length, 32);
  assert.equal(readSessionCookie(`${SESSION_COOKIE}=${value}`), value);
  assert.equal(readSessionCookie(`${SESSION_COOKIE}=${value}; ${SESSION_COOKIE}=${value}`), null);
  assert.equal(readSessionCookie(`${SESSION_COOKIE}=true`), null);
});
test("stored OTP context credentials are encrypted and bound to their session", () => {
  const secret = randomBytes(48).toString("hex"); const id = randomUUID(); const token = randomBytes(32).toString("base64url");
  const encrypted = encryptContext(secret, id, token);
  assert.equal(encrypted.toString().includes(token), false);
  assert.equal(decryptContext(secret, id, encrypted), token);
  assert.throws(() => decryptContext(secret, randomUUID(), encrypted));
  assert.throws(() => decryptContext("x".repeat(48), id, encrypted));
});
test("HTTP rejects cross-site login, missing Origin, oversized body and privilege fields before service calls", async () => {
  let called = 0;
  const runtime = () => ({ origin: "https://hepipro.test", service: { async login() { called++; throw new Error("must not call"); } } as unknown as ReturnType<typeof createLoginService> });
  function request(body: unknown, origin: string | null = "https://hepipro.test") {
    return new Request("https://hepipro.test/v1/auth/login", { method: "POST", headers: { "Content-Type": "application/json", ...(origin ? { Origin: origin } : {}) }, body: JSON.stringify(body) });
  }
  const valid = { email: "test@example.test", password: "test-password" };
  for (const [req, status] of [[request(valid, "https://evil.test"), 403], [request(valid, null), 403],
    [request({ ...valid, role: "Superadmin" }), 400], [request({ ...valid, mfaVerified: true }), 400],
    [request({ ...valid, password: "x".repeat(9000) }), 400]] as const) {
    const response = await handleAuth(req, "login", runtime); assert.equal(response.status, status); assert.equal(response.headers.get("cache-control"), "no-store");
  }
  assert.equal(called, 0);
});
