import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { authenticateMember, AuthError, type AuthOptions } from "../member-api/auth.ts";
import { verificationTransaction } from "../verification/service.ts";

export const TRUSTED_DEVICE_COOKIE = "__Host-hepipro-trusted-device";
export type AccountRole = "Member" | "Stokis" | "Master Stokis" | "Admin" | "Superadmin" | "Finance";
export type SessionState = Readonly<{
  memberId: string; role: AccountRole; authenticatedAt: number;
  mfaEnabled?: boolean; mfaVerifiedAt?: number; credentialUpdatedAt?: string;
}>;
// Must be implemented by the REAL login/session store, never by browser flags,
// registration OTP/manual evidence, a JWT role claim, or an allow-all callback.
export type ActiveSessionVerifier = {
  // When a client is supplied, use that transaction and lock the active session
  // and its policy source until commit, so revoke/role changes cannot race use.
  assertActive(input: Readonly<{ memberId: string; sessionId: string }>, client?: PoolClient): Promise<SessionState>;
};
export class TrustedDeviceError extends Error {
  readonly code: "INVALID_INPUT" | "SESSION_UNAVAILABLE" | "MFA_REQUIRED" | "DISABLED";
  constructor(code: TrustedDeviceError["code"]) { super(code); this.code = code; }
}
const hash = (value: string) => createHash("sha256").update(value).digest();
const uuid = "[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}";
const devicePattern = new RegExp(`^(${uuid})\\.([A-Za-z0-9_-]{43})$`, "i");
export function readTrustedDeviceCookie(header: string | null): string | null {
  if (!header || header.length > 8192) return null;
  const values = header.split(";").map((part) => part.trim()).filter((part) => part.startsWith(`${TRUSTED_DEVICE_COOKIE}=`));
  // Do not choose the first/last of shadowed cookies.
  if (values.length !== 1) return null;
  const value = values[0].slice(TRUSTED_DEVICE_COOKIE.length + 1);
  return devicePattern.test(value) ? value : null;
}
const cookieFlags = { httpOnly: true, secure: true, sameSite: "strict", path: "/" } as const;
export function clearTrustedDeviceCookie() {
  return { name: TRUSTED_DEVICE_COOKIE, value: "", ...cookieFlags, maxAge: 0, expires: new Date(0) };
}
type Claims = { sid?: unknown; auth_time?: unknown; amr?: unknown; mfa_at?: unknown };
type Principal = { memberId: string; sessionId: string; claims: Claims; state: SessionState; authorization: string };
type Policy = { enabled: boolean; validity_days: 7 | 30 | 90; version: string };
type PolicyResult = { enabled: boolean; validityDays: 7 | 30 | 90; version: string };
const policyResult = (row: Policy): PolicyResult => ({ enabled: row.enabled, validityDays: row.validity_days, version: row.version });
function reason(value: string): void {
  if (typeof value !== "string" || !value.trim() || Buffer.byteLength(value) > 1000 || value.includes("\0")) {
    throw new TrustedDeviceError("INVALID_INPUT");
  }
}

export function createTrustedDeviceService(options: {
  pool: Pool; auth: Pick<AuthOptions, "secret" | "issuer" | "audience">;
  freshMfaSeconds: number; sessions?: ActiveSessionVerifier;
}) {
  const { pool, sessions, freshMfaSeconds } = options;
  const auth = Object.freeze({ secret: options.auth.secret, issuer: options.auth.issuer, audience: options.auth.audience });
  if (!Number.isSafeInteger(freshMfaSeconds) || freshMfaSeconds < 1
      || Buffer.byteLength(auth.secret) < 32 || !auth.issuer || !auth.audience) {
    throw new TrustedDeviceError("INVALID_INPUT");
  }
  const reauthenticate = (principal: Principal) => authenticateMember(principal.authorization, auth);
  async function sessionState(memberId: string, sessionId: string, claims: Claims, db?: PoolClient): Promise<SessionState> {
    if (!sessions) throw new TrustedDeviceError("SESSION_UNAVAILABLE");
    const state = await sessions.assertActive(Object.freeze({ memberId, sessionId }), db);
    if (!state || state.memberId !== memberId || state.authenticatedAt !== claims.auth_time
        || !["Member", "Stokis", "Master Stokis", "Admin", "Superadmin", "Finance"].includes(state.role)
        || (state.mfaEnabled !== undefined && typeof state.mfaEnabled !== "boolean")) throw new AuthError("Unauthorized");
    return Object.freeze({ ...state });
  }
  async function principal(authorization: string | null, db?: PoolClient): Promise<Principal> {
    // Missing session issuer/verifier integration always denies;
    // there is no environment flag that can turn a cookie into authentication.
    if (!sessions) throw new TrustedDeviceError("SESSION_UNAVAILABLE");
    const memberId = authenticateMember(authorization, auth);
    const claims = JSON.parse(Buffer.from(authorization!.split(".")[1], "base64url").toString("utf8")) as Claims;
    if (typeof claims.sid !== "string" || claims.sid.length < 16 || claims.sid.length > 200
        || /[\s\0]/.test(claims.sid) || !Number.isSafeInteger(claims.auth_time)
        || (claims.auth_time as number) < 0 || (claims.auth_time as number) > Math.floor(Date.now() / 1000)) throw new AuthError("Unauthorized");
    const state = await sessionState(memberId, claims.sid, claims, db);
    const result = { memberId, sessionId: claims.sid, claims, state, authorization: authorization! };
    reauthenticate(result);
    return result;
  }
  function freshMfa(p: Principal): boolean {
    const now = Math.floor(Date.now() / 1000);
    return Array.isArray(p.claims.amr) && p.claims.amr.includes("mfa")
      && Number.isSafeInteger(p.claims.mfa_at) && p.claims.mfa_at === p.state.mfaVerifiedAt
      && (p.claims.mfa_at as number) >= p.state.authenticatedAt
      && (p.claims.mfa_at as number) <= now && (p.claims.mfa_at as number) >= now - freshMfaSeconds;
  }
  function requireFresh(p: Principal): void {
    reauthenticate(p);
    if (!freshMfa(p)) throw new TrustedDeviceError("MFA_REQUIRED");
  }
  async function account(db: PoolClient, p: Principal) {
    p.state = await sessionState(p.memberId, p.sessionId, p.claims, db);
    reauthenticate(p);
    const member = await db.query("SELECT id FROM members WHERE id=$1 FOR SHARE", [p.memberId]);
    if (!member.rows[0]) throw new AuthError("Unauthorized");
    const grant = await db.query(`SELECT s.member_id FROM verification_superadmins s
      WHERE s.member_id=$1 AND s.enabled FOR SHARE`, [p.memberId]);
    const superadmin = !!grant.rows[0];
    if (p.state.role === "Superadmin" && !superadmin) throw new AuthError("Unauthorized");
    return { superadmin, mfaRequired: superadmin || p.state.role === "Finance" || p.state.mfaEnabled === true };
  }
  async function requireSuperadmin(db: PoolClient, p: Principal): Promise<void> {
    if (!(await account(db, p)).superadmin) throw new AuthError("Unauthorized");
    requireFresh(p);
    const active = await db.query("SELECT 1 FROM members WHERE id=$1 AND status='Aktif'", [p.memberId]);
    if (!active.rows[0]) throw new AuthError("Unauthorized");
  }
  async function policy(db: PoolClient, update = false): Promise<Policy> {
    const result = await db.query<Policy>(`SELECT enabled,validity_days,version FROM trusted_device_policy
      WHERE singleton FOR ${update ? "UPDATE" : "SHARE"}`);
    if (!result.rows[0]) throw new TrustedDeviceError("DISABLED");
    return result.rows[0];
  }
  return {
    async getPolicy(authorization: string | null): Promise<PolicyResult> {
      const p = await principal(authorization);
      return verificationTransaction(pool, async (db) => {
        await account(db, p); const row = await policy(db); reauthenticate(p); return policyResult(row);
      });
    },
    async updatePolicy(authorization: string | null, input: { enabled: boolean; validityDays: 7 | 30 | 90; reason: string }) {
      const { enabled, validityDays, reason: changeReason } = input;
      if (typeof enabled !== "boolean" || ![7, 30, 90].includes(validityDays)) throw new TrustedDeviceError("INVALID_INPUT");
      reason(changeReason);
      const p = await principal(authorization);
      return verificationTransaction(pool, async (db) => {
        await requireSuperadmin(db, p); const current = await policy(db, true); requireFresh(p);
        if (current.enabled === enabled && current.validity_days === validityDays) return policyResult(current);
        const changed = await db.query<Policy>(`UPDATE trusted_device_policy SET enabled=$1,validity_days=$2,changed_by=$3,change_reason=$4
          WHERE singleton RETURNING enabled,validity_days,version`, [enabled, validityDays, p.memberId, changeReason]);
        return policyResult(changed.rows[0]);
      });
    },
    async rememberDevice(authorization: string | null, remember: boolean, client?: PoolClient) {
      if (typeof remember !== "boolean") throw new TrustedDeviceError("INVALID_INPUT");
      const p = await principal(authorization, client);
      const action = async (db: PoolClient) => {
        await account(db, p); requireFresh(p);
        if (!remember) return null;
        const current = await policy(db);
        if (!current.enabled) throw new TrustedDeviceError("DISABLED");
        requireFresh(p);
        const deviceId = randomUUID(); const secret = randomBytes(32).toString("base64url");
        const value = `${deviceId}.${secret}`;
        const inserted = await db.query<{ expires_at: Date }>(`WITH stamp AS MATERIALIZED (SELECT clock_timestamp() AS at)
          INSERT INTO trusted_devices
          (id,member_id,token_hash,enrollment_session_hash,policy_version,mfa_verified_at,created_at,expires_at)
          SELECT $1,$2,$3,$4,$5,to_timestamp($6),at,at+make_interval(days=>$7) FROM stamp RETURNING expires_at`,
        [deviceId, p.memberId, hash(value), hash(p.sessionId), current.version, p.claims.mfa_at, current.validity_days]);
        return { deviceId, cookie: { name: TRUSTED_DEVICE_COOKIE, value, ...cookieFlags,
          maxAge: current.validity_days * 86400, expires: inserted.rows[0].expires_at } };
      };
      return client ? action(client) : verificationTransaction(pool, action);
    },
    // Only an MFA decision for the login flow; never an access token,
    // session issuer, or proof that fresh MFA was performed on this login.
    async evaluateLogin(authorization: string | null, cookieHeader: string | null, client?: PoolClient) {
      const p = await principal(authorization, client); const value = readTrustedDeviceCookie(cookieHeader);
      const action = async (db: PoolClient) => {
        const settings = await account(db, p); const current = await policy(db);
        let via: "not_required" | "mfa" | "trusted_device" | "required" = "required";
        if (freshMfa(p)) via = "mfa";
        else if (!settings.mfaRequired) via = "not_required";
        else if (value && current.enabled) {
          const deviceId = value.split(".")[0];
          const found = await db.query<{ token_hash: Buffer }>(`SELECT token_hash FROM trusted_devices
            WHERE id=$1 AND member_id=$2 AND policy_version=$3 AND revoked_at IS NULL
              AND expires_at>clock_timestamp() AND ($4::timestamptz IS NULL OR created_at>=$4::timestamptz) FOR SHARE`, [deviceId, p.memberId, current.version,p.state.credentialUpdatedAt??null]);
          if (found.rows[0] && timingSafeEqual(found.rows[0].token_hash, hash(value))) via = "trusted_device";
        }
        reauthenticate(p);
        return { mfaRequired: settings.mfaRequired, satisfied: via !== "required", via };
      };
      return client ? action(client) : verificationTransaction(pool, action);
    },
    // Sensitive operations MUST call this, regardless of cookie or optional MFA.
    async requireFreshMfa(authorization: string | null): Promise<void> {
      const p = await principal(authorization);
      await verificationTransaction(pool, async (db) => { await account(db, p); requireFresh(p); });
    },
    async revokeDevice(authorization: string | null, deviceId: string, revokeReason: string) {
      if (!new RegExp(`^${uuid}$`, "i").test(deviceId)) throw new TrustedDeviceError("INVALID_INPUT");
      reason(revokeReason);
      const p = await principal(authorization);
      return verificationTransaction(pool, async (db) => {
        await requireSuperadmin(db, p); await policy(db);
        const existing = await db.query<{ revoked_at: Date | null }>("SELECT revoked_at FROM trusted_devices WHERE id=$1 FOR UPDATE", [deviceId]);
        requireFresh(p);
        if (!existing.rows[0]) throw new TrustedDeviceError("INVALID_INPUT");
        if (existing.rows[0].revoked_at) return { revoked: true as const };
        await db.query("UPDATE trusted_devices SET revoked_at=clock_timestamp(),revoked_by=$2,revoke_reason=$3 WHERE id=$1",
          [deviceId, p.memberId, revokeReason]);
        return { revoked: true as const };
      });
    },
  };
}
