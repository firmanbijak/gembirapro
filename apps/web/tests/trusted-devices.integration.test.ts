import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import pg from "pg";
import { AuthError } from "../lib/member-api/auth.ts";
import { createTrustedDeviceService, TRUSTED_DEVICE_COOKIE, TrustedDeviceError,
  type AccountRole, type ActiveSessionVerifier } from "../lib/mfa/trusted-devices.ts";
import { signedTestMemberToken, testAuthOptions } from "./helpers/member-authorization.ts";

const testUrl = process.env.HEPIPRO_TEST_DB_URL;
const migrationsDir = process.env.HEPIPRO_MIGRATIONS_DIR ?? path.resolve(import.meta.dirname, "../../../db/migrations");
const errorCode = (code: string) => (error: unknown) => error instanceof TrustedDeviceError && error.code === code;
const hash = (value: string) => createHash("sha256").update(value).digest();

test("Trusted Device foundation: policy, first MFA, expiry, revoke, device/account binding and bypass protection", {
  skip: !testUrl, timeout: 60_000,
}, async (t) => {
  const admin = new pg.Client({ connectionString: testUrl }); await admin.connect();
  let schema: string | undefined; let pool: pg.Pool | undefined;
  try {
    assert.equal((await admin.query("SELECT current_database() AS name")).rows[0].name, "hepipro_p02a_test");
    schema = `trusted_device_it_${process.pid}_${randomBytes(4).toString("hex")}`;
    await admin.query(`CREATE SCHEMA ${schema}`); await admin.query(`SET search_path TO ${schema}`);
    const migration = (name: string) => readFile(path.join(migrationsDir, name), "utf8");
    for (const name of ["0001_p02a_core", "0002_p02b_commerce", "0003_p02c_commissions", "0004_p03b_registration_requests",
      "0005_p03d1_consent", "0006_p03e1_voucher_ownership", "0007_p03f1_order_shipments", "0008_candidate_verification", "0009_trusted_devices"]) {
      await admin.query(await migration(`${name}.up.sql`));
    }
    await admin.query(await migration("0009_trusted_devices.down.sql"));
    assert.equal((await admin.query("SELECT to_regclass('trusted_devices') AS name")).rows[0].name, null);
    await admin.query(await migration("0009_trusted_devices.up.sql"));
    pool = new pg.Pool({ connectionString: testUrl, max: 4, options: `-c search_path=${schema}`, statement_timeout: 10_000 });
    const db = pool;
    const accounts = (await admin.query("INSERT INTO members(status) VALUES('Aktif'),('Aktif'),('Aktif') RETURNING id")).rows;
    const [superadmin, ordinary, other] = accounts as { id: string }[];
    await admin.query("INSERT INTO verification_superadmins(member_id,enabled) VALUES($1,true)", [superadmin.id]);
    // A genuine persisted session check for these isolated test fixtures ONLY.
    // No test issuer, session store or allow-all adapter is installed in production.
    await admin.query(`CREATE TABLE test_sessions(id uuid PRIMARY KEY,member_id bigint REFERENCES members(id),
      role text NOT NULL,mfa_enabled boolean NOT NULL,auth_time bigint NOT NULL,mfa_at bigint,active boolean NOT NULL DEFAULT true)`);
    const sessions: ActiveSessionVerifier = { async assertActive(input, client) {
      const found = await (client ?? db).query(`SELECT * FROM test_sessions WHERE id=$1 AND member_id=$2 AND active FOR SHARE`, [input.sessionId, input.memberId]);
      if (!found.rows[0]) throw new AuthError("Unauthorized");
      const row = found.rows[0];
      return { memberId: row.member_id as string, role: row.role as AccountRole, mfaEnabled: row.mfa_enabled as boolean,
        authenticatedAt: Number(row.auth_time), mfaVerifiedAt: row.mfa_at === null ? undefined : Number(row.mfa_at) };
    } };
    const service = createTrustedDeviceService({ pool: db, auth: { ...testAuthOptions, audience: "hepipro-member-api" }, freshMfaSeconds: 300, sessions });
    async function session(memberId: string, input: { role?: AccountRole; enabled?: boolean; mfa?: boolean; age?: number } = {}) {
      const id = randomUUID(); const at = Math.floor(Date.now() / 1000) - (input.age ?? 0);
      const role = input.role ?? "Member";
      await admin.query("INSERT INTO test_sessions(id,member_id,role,mfa_enabled,auth_time,mfa_at) VALUES($1,$2,$3,$4,$5,$6)",
        [id, memberId, role, input.enabled ?? false, at, input.mfa ? at : null]);
      const token = signedTestMemberToken(memberId, { sid: id, auth_time: at, amr: input.mfa ? ["pwd", "mfa"] : ["pwd"],
        ...(input.mfa ? { mfa_at: at } : {}) });
      return { token, id, at };
    }
    const adminMfa = await session(superadmin.id, { role: "Superadmin", mfa: true });
    const adminPrimary = await session(superadmin.id, { role: "Superadmin" });
    const memberMfa = await session(ordinary.id, { enabled: true, mfa: true });
    const memberPrimary = await session(ordinary.id, { enabled: true });
    const cookieHeader = (value: string) => `${TRUSTED_DEVICE_COOKIE}=${value}`;
    async function remember(token = memberMfa.token) {
      const result = await service.rememberDevice(token, true); assert.ok(result); return result;
    }
    const setPolicy = (enabled: boolean, validityDays: 7 | 30 | 90 = 30) => service.updatePolicy(adminMfa.token,
      { enabled, validityDays, reason: "Explicit isolated test policy change" });

    await t.test("empty up/down works; safe initial state is disabled with FIX default 30 days", async () => {
      assert.deepEqual(await service.getPolicy(adminMfa.token), { enabled: false, validityDays: 30, version: "1" });
      await assert.rejects(remember(), errorCode("DISABLED"));
    });
    await t.test("optional roles default to no MFA; Superadmin cannot turn off first MFA", async () => {
      for (const role of ["Member", "Stokis", "Master Stokis", "Admin"] as const) {
        const user = await session(other.id, { role });
        assert.deepEqual(await service.evaluateLogin(user.token, null), { mfaRequired: false, satisfied: true, via: "not_required" });
      }
      assert.deepEqual(await service.evaluateLogin(adminPrimary.token, null), { mfaRequired: true, satisfied: false, via: "required" });
      const disguised = await session(superadmin.id, { role: "Member", enabled: false });
      assert.equal((await service.evaluateLogin(disguised.token, null)).satisfied, false);
      const finance = await session(other.id, { role: "Finance" });
      assert.equal((await service.evaluateLogin(finance.token, null)).mfaRequired, true);
    });
    await t.test("only Superadmin with current real-session MFA can change 7/30/90 policy, with audit", async () => {
      await assert.rejects(service.updatePolicy(memberMfa.token, { enabled: true, validityDays: 30, reason: "test" }), AuthError);
      await assert.rejects(service.updatePolicy(adminPrimary.token, { enabled: true, validityDays: 30, reason: "test" }), errorCode("MFA_REQUIRED"));
      for (const days of [7, 90, 30] as const) assert.equal((await setPolicy(true, days)).validityDays, days);
      const audit = (await admin.query("SELECT * FROM trusted_device_audit WHERE event='POLICY_CHANGED' ORDER BY id")).rows;
      assert.equal(audit.length, 3); assert.equal(audit[0].previous_enabled, false);
      assert.equal(audit[2].actor_member_id, superadmin.id); assert.ok(audit[2].occurred_at instanceof Date);
    });
    await t.test("remember requires explicit choice and fresh MFA; cookies are secure and raw token never persists", async () => {
      await assert.rejects(service.rememberDevice(memberPrimary.token, true), errorCode("MFA_REQUIRED"));
      await assert.rejects(service.rememberDevice(adminPrimary.token, true), errorCode("MFA_REQUIRED"));
      assert.equal(await service.rememberDevice(memberMfa.token, false), null);
      assert.equal((await admin.query("SELECT count(*) AS n FROM trusted_devices")).rows[0].n, "0");
      const trusted = await remember(); const cookie = trusted.cookie;
      assert.equal(cookie.secure, true); assert.equal(cookie.httpOnly, true); assert.equal(cookie.sameSite, "strict");
      assert.equal(cookie.path, "/"); assert.equal(cookie.maxAge, 30 * 86400); assert.equal("domain" in cookie, false);
      const stored = (await admin.query("SELECT * FROM trusted_devices WHERE id=$1", [trusted.deviceId])).rows[0];
      assert.equal(stored.token_hash.length, 32); assert.deepEqual(stored.token_hash, hash(cookie.value));
      assert.equal(JSON.stringify(stored).includes(cookie.value), false);
      assert.equal(JSON.stringify((await admin.query("SELECT * FROM trusted_device_audit")).rows).includes(cookie.value), false);
    });
    await t.test("trusted device permits the next authenticated login without pretending fresh MFA", async () => {
      const trusted = await remember(); const next = await session(ordinary.id, { enabled: true });
      assert.deepEqual(await service.evaluateLogin(next.token, cookieHeader(trusted.cookie.value)), { mfaRequired: true, satisfied: true, via: "trusted_device" });
      const saDevice = await remember(adminMfa.token);
      assert.equal((await service.evaluateLogin(adminPrimary.token, cookieHeader(saDevice.cookie.value))).via, "trusted_device");
      await assert.rejects(service.evaluateLogin(null, cookieHeader(trusted.cookie.value)), AuthError);
      await assert.rejects(service.requireFreshMfa(next.token), errorCode("MFA_REQUIRED"));
      await service.requireFreshMfa(memberMfa.token);
    });
    await t.test("new device, forged token, cookie shadowing and account swapping do not skip active MFA", async () => {
      const trusted = await remember(); const differentAccount = await session(other.id, { enabled: true });
      for (const header of [null, "User-Agent=trusted; IP=127.0.0.1", `${TRUSTED_DEVICE_COOKIE}=true`,
        cookieHeader(trusted.cookie.value.slice(0, -1) + (trusted.cookie.value.endsWith("x") ? "y" : "x")),
        `${cookieHeader(trusted.cookie.value)}; ${cookieHeader(trusted.cookie.value)}`]) {
        assert.equal((await service.evaluateLogin(memberPrimary.token, header)).satisfied, false);
      }
      assert.equal((await service.evaluateLogin(differentAccount.token, cookieHeader(trusted.cookie.value))).satisfied, false);
      const secondDevice = await remember(); assert.notEqual(secondDevice.cookie.value, trusted.cookie.value);
    });
    await t.test("database expiry overrides a still-present browser cookie", async () => {
      const trusted = await remember(); const id = randomUUID(); const value = `${id}.${randomBytes(32).toString("base64url")}`;
      // An expired historical device fixture; no fake OTP/MFA provider is installed.
      await admin.query(`INSERT INTO trusted_devices(id,member_id,token_hash,enrollment_session_hash,policy_version,mfa_verified_at,created_at,expires_at)
        SELECT $1,member_id,$2,enrollment_session_hash,policy_version,statement_timestamp()-interval '32 days',
          statement_timestamp()-interval '31 days',statement_timestamp()-interval '1 day' FROM trusted_devices WHERE id=$3`, [id, hash(value), trusted.deviceId]);
      assert.equal((await service.evaluateLogin(memberPrimary.token, cookieHeader(value))).satisfied, false);
    });
    await t.test("revocation is admin-only, immediate and concurrency safe; retries produce one audit event", async () => {
      const trusted = await remember();
      await assert.rejects(service.revokeDevice(memberMfa.token, trusted.deviceId, "test"), AuthError);
      await assert.rejects(service.revokeDevice(adminPrimary.token, trusted.deviceId, "test"), errorCode("MFA_REQUIRED"));
      const result = await Promise.all([service.revokeDevice(adminMfa.token, trusted.deviceId, "Device lost"),
        service.revokeDevice(adminMfa.token, trusted.deviceId, "Device lost")]);
      assert.deepEqual(result, [{ revoked: true }, { revoked: true }]);
      assert.equal((await service.evaluateLogin(memberPrimary.token, cookieHeader(trusted.cookie.value))).satisfied, false);
      assert.equal((await admin.query("SELECT count(*) AS n FROM trusted_device_audit WHERE device_id=$1 AND event='DEVICE_REVOKED'", [trusted.deviceId])).rows[0].n, "1");
    });
    await t.test("disable/re-enable or lifetime changes never resurrect or extend old trust", async () => {
      const trusted = await remember(); await setPolicy(false);
      assert.equal((await service.evaluateLogin(memberPrimary.token, cookieHeader(trusted.cookie.value))).satisfied, false);
      await assert.rejects(remember(), errorCode("DISABLED")); await setPolicy(true);
      assert.equal((await service.evaluateLogin(memberPrimary.token, cookieHeader(trusted.cookie.value))).satisfied, false);
      for (const days of [7, 90, 30] as const) {
        await setPolicy(true, days); const device = await remember(); assert.equal(device.cookie.maxAge, days * 86400);
      }
    });
    await t.test("stale MFA, trusted-device amr and signed frontend claims cannot forge fresh server MFA", async () => {
      const stale = await session(ordinary.id, { enabled: true, mfa: true, age: 600 });
      await assert.rejects(remember(stale.token), errorCode("MFA_REQUIRED"));
      for (const claims of [{ amr: ["mfa"], mfa_at: memberPrimary.at },
        { amr: ["trusted_device"], mfa_at: memberPrimary.at }, { role: "Superadmin", verified: true }]) {
        const token = signedTestMemberToken(ordinary.id, { sid: memberPrimary.id, auth_time: memberPrimary.at, ...claims });
        await assert.rejects(remember(token), errorCode("MFA_REQUIRED"));
      }
      const tampered = memberMfa.token.slice(0, -3) + "xxx";
      await assert.rejects(service.evaluateLogin(tampered, null), AuthError);
      await assert.rejects(remember(signedTestMemberToken(ordinary.id, { amr: ["mfa"] })), AuthError);
    });
    await t.test("revoked sessions and missing real session integration deny even valid device/MFA tokens", async () => {
      const trusted = await remember(); const revoked = await session(ordinary.id, { enabled: true });
      await admin.query("UPDATE test_sessions SET active=false WHERE id=$1", [revoked.id]);
      await assert.rejects(service.evaluateLogin(revoked.token, cookieHeader(trusted.cookie.value)), AuthError);
      const unbound = createTrustedDeviceService({ pool: db, auth: { ...testAuthOptions, audience: "hepipro-member-api" }, freshMfaSeconds: 300 });
      await assert.rejects(unbound.evaluateLogin(memberMfa.token, cookieHeader(trusted.cookie.value)), errorCode("SESSION_UNAVAILABLE"));
      await assert.rejects(unbound.rememberDevice(memberMfa.token, true), errorCode("SESSION_UNAVAILABLE"));
    });
    await t.test("audit failure rolls back enrollment, policy changes and revocation", async () => {
      const trusted = await remember(); const beforePolicy = await service.getPolicy(adminMfa.token);
      const count = (await admin.query("SELECT count(*) AS n FROM trusted_devices")).rows[0].n;
      await admin.query(`CREATE FUNCTION fail_trusted_audit_test() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'forced trusted audit failure'; END; $$`);
      await admin.query("CREATE TRIGGER fail_trusted_audit_test BEFORE INSERT ON trusted_device_audit FOR EACH ROW EXECUTE FUNCTION fail_trusted_audit_test()");
      try {
        await assert.rejects(remember(), /forced trusted audit failure/);
        await assert.rejects(setPolicy(false), /forced trusted audit failure/);
        await assert.rejects(service.revokeDevice(adminMfa.token, trusted.deviceId, "test"), /forced trusted audit failure/);
        assert.equal((await admin.query("SELECT count(*) AS n FROM trusted_devices")).rows[0].n, count);
        assert.deepEqual(await service.getPolicy(adminMfa.token), beforePolicy);
        assert.equal((await service.evaluateLogin(memberPrimary.token, cookieHeader(trusted.cookie.value))).via, "trusted_device");
      } finally { await admin.query("DROP TRIGGER fail_trusted_audit_test ON trusted_device_audit"); await admin.query("DROP FUNCTION fail_trusted_audit_test()"); }
    });
    await t.test("history/policy constraints reject tampering; populated rollback preserves all records", async () => {
      const trusted = await remember();
      await assert.rejects(admin.query("UPDATE trusted_devices SET token_hash=$2 WHERE id=$1", [trusted.deviceId, hash("forged")]), /only revocation/);
      await assert.rejects(admin.query("UPDATE trusted_devices SET expires_at=expires_at+interval '1 day' WHERE id=$1", [trusted.deviceId]), /only revocation/);
      await assert.rejects(admin.query("DELETE FROM trusted_devices WHERE id=$1", [trusted.deviceId]), /cannot be deleted/);
      await assert.rejects(admin.query("UPDATE trusted_device_audit SET reason='forged'"), /cannot be modified/);
      await assert.rejects(admin.query("DELETE FROM trusted_device_policy"), /cannot be deleted/);
      await admin.query("UPDATE verification_superadmins SET enabled=false WHERE member_id=$1", [superadmin.id]);
      await assert.rejects(setPolicy(false), AuthError);
      await admin.query("UPDATE verification_superadmins SET enabled=true WHERE member_id=$1", [superadmin.id]);
      await assert.rejects(admin.query(await migration("0009_trusted_devices.down.sql")), /rollback refused/); await admin.query("ROLLBACK");
      assert.equal((await service.evaluateLogin(memberPrimary.token, cookieHeader(trusted.cookie.value))).via, "trusted_device");
    });
  } finally {
    await pool?.end();
    if (schema) { await admin.query("ROLLBACK"); await admin.query("SET search_path TO public"); await admin.query(`DROP SCHEMA ${schema} CASCADE`); }
    await admin.end();
  }
});
