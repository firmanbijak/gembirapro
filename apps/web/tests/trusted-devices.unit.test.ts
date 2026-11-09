import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import test from "node:test";
import type { Pool } from "pg";
import { createTrustedDeviceService, TRUSTED_DEVICE_COOKIE, readTrustedDeviceCookie,
  clearTrustedDeviceCookie, TrustedDeviceError, type ActiveSessionVerifier } from "../lib/mfa/trusted-devices.ts";
import { AuthError } from "../lib/member-api/auth.ts";
import { signedTestMemberToken, testAuthOptions } from "./helpers/member-authorization.ts";

const auth = { ...testAuthOptions, audience: "hepipro-member-api" };
test("trusted cookie parsing rejects duplicates, malformed values and unrelated browser identifiers", () => {
  const token = `${randomUUID()}.${randomBytes(32).toString("base64url")}`;
  const header = `${TRUSTED_DEVICE_COOKIE}=${token}`;
  assert.equal(readTrustedDeviceCookie(header), token);
  assert.equal(readTrustedDeviceCookie(`other=foo; ${header}; another=bar`), token);
  for (const value of [null, "User-Agent=trusted; IP=127.0.0.1", "deviceId=1", header + "; " + header,
    header + "\r\nX-Forged: true", `${TRUSTED_DEVICE_COOKIE}=true`, `${TRUSTED_DEVICE_COOKIE}=${encodeURIComponent(token)}%00`, "x".repeat(8193)]) {
    assert.equal(readTrustedDeviceCookie(value), null);
  }
});
test("cookie deletion keeps __Host protection, Secure, HttpOnly and SameSite Strict", () => {
  assert.deepEqual(clearTrustedDeviceCookie(), { name: TRUSTED_DEVICE_COOKIE, value: "", httpOnly: true, secure: true,
    sameSite: "strict", path: "/", maxAge: 0, expires: new Date(0) });
  assert.equal("domain" in clearTrustedDeviceCookie(), false);
});
test("no real session verifier means no trusted-device decision, enrollment or policy bypass", async () => {
  let connections = 0;
  const pool = { async connect() { connections++; throw new Error("must not connect"); } } as unknown as Pool;
  const service = createTrustedDeviceService({ pool, auth, freshMfaSeconds: 300 });
  const token = signedTestMemberToken("1", { amr: ["mfa"], sid: randomUUID(), auth_time: Math.floor(Date.now() / 1000) });
  for (const action of [() => service.evaluateLogin(token, `${TRUSTED_DEVICE_COOKIE}=true`),
    () => service.rememberDevice(token, true), () => service.requireFreshMfa(token),
    () => service.updatePolicy(token, { enabled: true, validityDays: 30, reason: "test" })]) {
    await assert.rejects(action(), (error: unknown) => error instanceof TrustedDeviceError && error.code === "SESSION_UNAVAILABLE");
  }
  assert.equal(connections, 0);
});
test("signature, expiry and server-bound session identity are checked before database access", async () => {
  let connections = 0;
  const pool = { async connect() { connections++; throw new Error("must not connect"); } } as unknown as Pool;
  const sessions: ActiveSessionVerifier = { async assertActive({ memberId }) {
    return { memberId, role: "Member", authenticatedAt: 1 };
  } };
  const service = createTrustedDeviceService({ pool, auth, freshMfaSeconds: 300, sessions });
  const now = Math.floor(Date.now() / 1000);
  for (const token of [null, signedTestMemberToken("1", { exp: 1 }), signedTestMemberToken("1"),
    signedTestMemberToken("1", { sid: "short", auth_time: now }),
    signedTestMemberToken("1", { sid: randomUUID(), auth_time: now }),
    signedTestMemberToken("1", { sid: randomUUID(), auth_time: now + 100 }),
    signedTestMemberToken("1", { aud: "another-issuer", sid: randomUUID(), auth_time: now })]) {
    await assert.rejects(service.evaluateLogin(token, null), AuthError);
  }
  const expiredWithClockInjection = createTrustedDeviceService({ pool,
    auth: { ...auth, nowSeconds: 0 } as typeof auth, freshMfaSeconds: 300, sessions });
  await assert.rejects(expiredWithClockInjection.evaluateLogin(signedTestMemberToken("1", { exp: 1 }), null), AuthError);
  assert.equal(connections, 0);
});
test("policy accepts only explicit boolean and FIX duration choices", async () => {
  const service = createTrustedDeviceService({ pool: {} as Pool, auth, freshMfaSeconds: 300 });
  for (const days of [0, 14, 31, 365, NaN]) {
    await assert.rejects(service.updatePolicy(null, { enabled: true, validityDays: days as 30, reason: "test" }), TrustedDeviceError);
  }
  await assert.rejects(service.updatePolicy(null, { enabled: "true" as unknown as boolean, validityDays: 30, reason: "test" }), TrustedDeviceError);
  await assert.rejects(service.updatePolicy(null, { enabled: true, validityDays: 30, reason: " " }), TrustedDeviceError);
  await assert.rejects(service.rememberDevice(null, "true" as unknown as boolean), TrustedDeviceError);
  assert.throws(() => createTrustedDeviceService({ pool: {} as Pool, auth, freshMfaSeconds: 0 }), TrustedDeviceError);
});
