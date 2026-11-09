import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import pg from "pg";
import { createLoginService, provisionLoginCredential, type LoginPolicy } from "../lib/auth/service.ts";
import { LoginError, SESSION_COOKIE } from "../lib/auth/primitives.ts";
import { handleAuth } from "../lib/auth/http.ts";
import { createVerificationService, assertCandidateVerification, VerificationError, verificationTransaction } from "../lib/verification/service.ts";
import { testPolicy } from "./helpers/verification.ts";

const testUrl = process.env.HEPIPRO_TEST_DB_URL;
const migrationsDir = process.env.HEPIPRO_MIGRATIONS_DIR ?? path.resolve(import.meta.dirname, "../../../db/migrations");
const rejected = (code: string) => (e: unknown) => e instanceof LoginError && e.code === code;
const password = "synthetic-H1-password-for-tests";

test("P03-H1 real password login, OTP MFA, Trusted Device, sessions and security regression", {
  // Full migration roundtrips plus scrypt can exceed 90s on the 2 GB VPS.
  // This changes only the test deadline, never runtime security policy.
  skip: !testUrl, timeout: 180_000,
}, async (t) => {
  const admin = new pg.Client({ connectionString: testUrl }); await admin.connect();
  let schema: string | undefined; let pool: pg.Pool | undefined;
  try {
    assert.equal((await admin.query("SELECT current_database() AS name")).rows[0].name, "hepipro_p02a_test");
    schema = `auth_h1_${process.pid}_${randomBytes(4).toString("hex")}`;
    await admin.query(`CREATE SCHEMA ${schema}`); await admin.query(`SET search_path TO ${schema}`);
    for (const file of (await readdir(migrationsDir)).filter((f) => f.endsWith(".up.sql")).sort()) {
      await admin.query(await readFile(path.join(migrationsDir, file), "utf8"));
    }
    await admin.query(await readFile(path.join(migrationsDir, '0026_member_account_access.down.sql'), 'utf8'));
    await admin.query(await readFile(path.join(migrationsDir, '0025_member_login_activation.down.sql'), 'utf8'));
    // CRM extends OTP purposes; reverse that dependent migration before login's purpose column.
    await admin.query(await readFile(path.join(migrationsDir, '0023_crm_smart_reminders.down.sql'), 'utf8'));
    await admin.query(await readFile(path.join(migrationsDir, '0022_crm_daily_followup.down.sql'), 'utf8'));
    await admin.query(await readFile(path.join(migrationsDir, '0021_crm_internal_automation.down.sql'), 'utf8'));
    await admin.query(await readFile(path.join(migrationsDir, '0020_member_crm.down.sql'), 'utf8'));
    const down = await readFile(path.join(migrationsDir, "0010_login_sessions.down.sql"), "utf8");
    await admin.query(down);
    assert.equal((await admin.query("SELECT to_regclass('auth_sessions') AS name")).rows[0].name, null);
    await admin.query(await readFile(path.join(migrationsDir, "0010_login_sessions.up.sql"), "utf8"));
    await admin.query(await readFile(path.join(migrationsDir, '0020_member_crm.up.sql'), 'utf8'));
    await admin.query(await readFile(path.join(migrationsDir, '0021_crm_internal_automation.up.sql'), 'utf8'));
    await admin.query(await readFile(path.join(migrationsDir, '0022_crm_daily_followup.up.sql'), 'utf8'));
    await admin.query(await readFile(path.join(migrationsDir, '0023_crm_smart_reminders.up.sql'), 'utf8'));
    await admin.query(await readFile(path.join(migrationsDir, '0025_member_login_activation.up.sql'), 'utf8'));
    await admin.query(await readFile(path.join(migrationsDir, '0026_member_account_access.up.sql'), 'utf8'));
    // A production-sized pool of two proves internal callbacks do not acquire nested connections.
    pool = new pg.Pool({ connectionString: testUrl, max: 2, options: `-c search_path=${schema}`, statement_timeout: 12_000 });
    const db = pool;
    const ids = (await admin.query("INSERT INTO members(status) VALUES('Aktif'),('Aktif'),('Aktif'),('Aktif') RETURNING id")).rows as { id: string }[];
    const [member, sa, other, finance] = ids;
    for (const [i, account] of ids.entries()) await provisionLoginCredential(db, { memberId: account.id, email: `h1-${i}@example.test`,
      password, enabled: true, contactVerificationRef: "isolated-test-verified-contact" }, 12);
    await admin.query("INSERT INTO verification_superadmins(member_id,enabled) VALUES($1,true)", [sa.id]);
    await admin.query("UPDATE login_credentials SET role='Finance' WHERE member_id=$1", [finance.id]);
    const messages: { destination: string; code: string; challengeId: string }[] = [];
    const otpSecret = randomBytes(48).toString("hex"); const fingerprintSecret = randomBytes(48).toString("hex");
    const otp = createVerificationService({ pool: db, otpSecret, fingerprintSecret, purpose: "login_mfa", policy: testPolicy,
      email: { async send(input) { messages.push({ destination: input.destination, code: input.code, challengeId: input.challengeId }); } },
      whatsapp: { async send() { throw new Error("No test WA provider"); } }, adminAuth: { secret: "", issuer: "test" } });
    const policy: LoginPolicy = { sessionSeconds: 3600, pendingSeconds: 300, freshMfaSeconds: 300,
      windowSeconds: 900, accountLimit: 1000, globalLimit: 1000, passwordMinLength: 12 };
    const secret = randomBytes(48).toString("hex"); const rateSecret = randomBytes(48).toString("hex");
    const service = createLoginService({ pool: db, secret, issuer: "h1-test-real-server", rateSecret, policy, otp });
    const cookie = (value: string) => `${SESSION_COOKIE}=${value}`;
    const login = (index: number, previous: string | null = null) => service.login({ email: `h1-${index}@example.test`, password }, previous);
    async function mfa(header: string, rememberDevice = false) {
      const challenge = await service.sendMfa(header); const message = messages.find((m) => m.challengeId === challenge.challengeId)!;
      return service.verifyMfa(header, { ...challenge, code: message.code, rememberDevice });
    }
    let saCookie: string;

    await t.test("migration roundtrip; no automatic Superadmin, roles or credentials", async () => {
      assert.equal((await admin.query("SELECT count(*) AS n FROM verification_superadmins")).rows[0].n, "1");
      assert.equal((await admin.query("SELECT role FROM login_credentials WHERE member_id=$1", [sa.id])).rows[0].role, "Member");
      const row = (await admin.query("SELECT * FROM login_credentials WHERE member_id=$1", [member.id])).rows[0];
      assert.ok(row.password_hash.startsWith("scrypt$131072$8$1$")); assert.equal(row.password_hash.includes(password), false);
    });
    await t.test("email and password are checked server-side; unknown, wrong and disabled credentials fail", async () => {
      await assert.rejects(service.login({ email: "unknown@example.test", password }), rejected("UNAUTHORIZED"));
      await assert.rejects(service.login({ email: "h1-0@example.test", password: "wrong-password" }), rejected("UNAUTHORIZED"));
      await admin.query("UPDATE login_credentials SET enabled=false WHERE member_id=$1", [other.id]);
      await assert.rejects(login(2), rejected("UNAUTHORIZED"));
      await admin.query("UPDATE login_credentials SET enabled=true WHERE member_id=$1", [other.id]);
      assert.equal((await admin.query("SELECT count(*) AS n FROM auth_sessions")).rows[0].n, "0");
    });
    await t.test("optional Member login issues opaque secure cookie and live server role", async () => {
      const logged = await login(0); assert.equal(logged.state, "ACTIVE");
      assert.equal(logged.cookie.httpOnly, true); assert.equal(logged.cookie.secure, true); assert.equal(logged.cookie.sameSite, "strict");
      const session = await service.authenticate(cookie(logged.cookie.value));
      assert.equal(session.memberId, member.id); assert.equal(session.role, "Member"); assert.deepEqual(session.permissions, ["profile:self"]);
      const stored = (await admin.query("SELECT * FROM auth_sessions WHERE id=$1", [logged.cookie.value.split(".")[0]])).rows[0];
      assert.equal(stored.token_hash.length, 32); assert.equal(JSON.stringify(stored).includes(logged.cookie.value), false);
      await assert.rejects(service.authenticate(cookie(logged.cookie.value+"x")), rejected("UNAUTHORIZED"));
    });
    await t.test("Superadmin and Finance must complete MFA; pending sessions have no access", async () => {
      const pending = await login(1); assert.equal(pending.state, "MFA_REQUIRED");
      await assert.rejects(service.authenticate(cookie(pending.cookie.value)), rejected("MFA_REQUIRED"));
      await assert.rejects(service.updateTrustedPolicy(cookie(pending.cookie.value), { enabled: true, validityDays: 30, reason: "test" }), rejected("MFA_REQUIRED"));
      const activated = await mfa(cookie(pending.cookie.value)); saCookie = cookie(activated.cookie.value);
      assert.equal((await service.authenticate(saCookie)).role, "Superadmin");
      assert.equal((await service.authenticate(saCookie)).mfaMethod, "otp");
      await assert.rejects(service.authenticate(cookie(pending.cookie.value)), rejected("UNAUTHORIZED"));
      assert.equal((await login(3)).state, "MFA_REQUIRED");
      await service.updateTrustedPolicy(saCookie, { enabled: true, validityDays: 30, reason: "Enable in disposable test" });
    });
    await t.test("Trusted Device follows real MFA, skips only login OTP and never supplies fresh MFA", async () => {
      const pending = await login(1); const activated = await mfa(cookie(pending.cookie.value), true); assert.ok(activated.deviceCookie);
      const trustedHeader = `${activated.deviceCookie.name}=${activated.deviceCookie.value}`;
      const remembered = await login(1, trustedHeader); assert.equal(remembered.state, "ACTIVE");
      const rememberedCookie = cookie(remembered.cookie.value);
      assert.equal((await service.authenticate(rememberedCookie)).mfaMethod, "trusted_device");
      await assert.rejects(service.updateTrustedPolicy(rememberedCookie, { enabled: false, validityDays: 30, reason: "test" }));
      const stepped = await mfa(rememberedCookie); assert.equal((await service.authenticate(cookie(stepped.cookie.value))).mfaMethod, "otp");
      const deviceId = activated.deviceCookie.value.split(".")[0];
      await service.revokeTrustedDevice(saCookie, deviceId, "Lost device test");
      assert.equal((await login(1, trustedHeader)).state, "MFA_REQUIRED");
      assert.equal((await login(1)).state, "MFA_REQUIRED");
    });
    await t.test("device/account swapping, forged cookies, expired and policy-disabled trust require MFA", async () => {
      const pending = await login(1); const active = await mfa(cookie(pending.cookie.value), true); const d = active.deviceCookie!;
      const trustedHeader = `${d.name}=${d.value}`;
      await service.setMfaEnabled(saCookie, other.id, true, "Test account MFA");
      assert.equal((await login(2, trustedHeader)).state, "MFA_REQUIRED");
      assert.equal((await login(1, `${d.name}=${d.value.slice(0,-1)}${d.value.endsWith('x')?'y':'x'}`)).state, "MFA_REQUIRED");
      const expiredId=randomUUID(); const expiredValue=`${expiredId}.${randomBytes(32).toString('base64url')}`;
      await admin.query(`INSERT INTO trusted_devices(id,member_id,token_hash,enrollment_session_hash,policy_version,mfa_verified_at,created_at,expires_at)
        SELECT $1,member_id,$2,enrollment_session_hash,policy_version,statement_timestamp()-interval '32 days',
          statement_timestamp()-interval '31 days',statement_timestamp()-interval '1 day' FROM trusted_devices WHERE id=$3`,
      [expiredId,createHash('sha256').update(expiredValue).digest(),d.value.split('.')[0]]);
      assert.equal((await login(1,`${d.name}=${expiredValue}`)).state,'MFA_REQUIRED');
      await service.updateTrustedPolicy(saCookie, { enabled: false, validityDays: 30, reason: "Policy disabled test" });
      assert.equal((await login(1, trustedHeader)).state, "MFA_REQUIRED");
      await service.updateTrustedPolicy(saCookie, { enabled: true, validityDays: 30, reason: "Policy restored test" });
      assert.equal((await login(1, trustedHeader)).state, "MFA_REQUIRED");
    });
    await t.test("logout revokes immediately and session expiry is checked in the database", async () => {
      const logged = await login(0); const header = cookie(logged.cookie.value);
      await service.logout(header); await service.logout(header);
      await assert.rejects(service.authenticate(header), rejected("UNAUTHORIZED"));
      const expired = await login(0); const id = expired.cookie.value.split(".")[0];
      await admin.query("UPDATE auth_sessions SET authenticated_at=clock_timestamp()-interval '2 hours',expires_at=clock_timestamp()-interval '1 hour' WHERE id=$1", [id]);
      await assert.rejects(service.authenticate(cookie(expired.cookie.value)), rejected("UNAUTHORIZED"));
    });
    await t.test("logout of a rotated cookie revokes its successor, including concurrent MFA activation", async () => {
      const pending=await login(1);const old=cookie(pending.cookie.value);const active=await mfa(old);
      await service.logout(old);
      await assert.rejects(service.authenticate(cookie(active.cookie.value)),rejected('UNAUTHORIZED'));
      const another=await login(1);const header=cookie(another.cookie.value);const challenge=await service.sendMfa(header);
      const code=messages.find((m)=>m.challengeId===challenge.challengeId)!.code;
      const raced=await Promise.allSettled([service.verifyMfa(header,{...challenge,code,rememberDevice:false}),service.logout(header)]);
      assert.equal(raced[1].status,'fulfilled');
      if(raced[0].status==='fulfilled') await assert.rejects(service.authenticate(cookie(raced[0].value.cookie.value)),rejected('UNAUTHORIZED'));
      assert.equal((await admin.query("SELECT count(*) AS n FROM auth_sessions WHERE family_id=$1 AND state='ACTIVE'",[another.cookie.value.split('.')[0]])).rows[0].n,'0');
    });
    await t.test("MFA settings are Superadmin-only, cannot disable Superadmin and revoke old account sessions", async () => {
      const user = await login(0);
      await assert.rejects(service.setMfaEnabled(cookie(user.cookie.value), other.id, false, "attempt"), rejected("FORBIDDEN"));
      await assert.rejects(service.setMfaEnabled(saCookie, sa.id, false, "attempt"), rejected("FORBIDDEN"));
      await service.setMfaEnabled(saCookie, member.id, true, "Member opts in through authorized admin");
      await assert.rejects(service.authenticate(cookie(user.cookie.value)), rejected("UNAUTHORIZED"));
      assert.equal((await login(0)).state, "MFA_REQUIRED");
      await service.setMfaEnabled(saCookie, member.id, false, "Restore test default");
    });
    await t.test("concurrent OTP verification creates exactly one active session and consumes proof once", async () => {
      const pending = await login(1); const header = cookie(pending.cookie.value); const challenge = await service.sendMfa(header);
      const code = messages.find((m) => m.challengeId===challenge.challengeId)!.code;
      const results = await Promise.allSettled([service.verifyMfa(header,{...challenge,code,rememberDevice:true}), service.verifyMfa(header,{...challenge,code,rememberDevice:true})]);
      assert.equal(results.filter((r)=>r.status==='fulfilled').length,1);
      const processId = (await admin.query("SELECT process_id FROM otp_challenges WHERE id=$1",[challenge.challengeId])).rows[0].process_id;
      assert.equal((await admin.query("SELECT count(*) AS n FROM login_mfa_consumptions WHERE process_id=$1",[processId])).rows[0].n,"1");
    });
    await t.test("activation/audit failure rolls back OTP, device, proof consumption and session rotation", async () => {
      const pending = await login(1); const header = cookie(pending.cookie.value); const challenge = await service.sendMfa(header);
      const code = messages.find((m)=>m.challengeId===challenge.challengeId)!.code;
      const counts = async () => (await admin.query(`SELECT (SELECT count(*) FROM auth_sessions) AS sessions,
        (SELECT count(*) FROM trusted_devices) AS devices,(SELECT count(*) FROM login_mfa_consumptions) AS proofs`)).rows[0];
      const before = await counts();
      await admin.query(`CREATE FUNCTION fail_auth_audit_test() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN IF NEW.event='MFA_ACTIVE' THEN RAISE EXCEPTION 'forced auth audit failure'; END IF; RETURN NEW; END; $$`);
      await admin.query("CREATE TRIGGER fail_auth_audit_test BEFORE INSERT ON auth_audit FOR EACH ROW EXECUTE FUNCTION fail_auth_audit_test()");
      try { await assert.rejects(service.verifyMfa(header,{...challenge,code,rememberDevice:true}),/forced auth audit failure/); assert.deepEqual(await counts(),before); }
      finally { await admin.query("DROP TRIGGER fail_auth_audit_test ON auth_audit"); await admin.query("DROP FUNCTION fail_auth_audit_test()"); }
      assert.equal((await service.verifyMfa(header,{...challenge,code,rememberDevice:true})).state,"ACTIVE");
    });
    await t.test("login and registration OTP purposes cannot be interchanged or manually approved for login", async () => {
      const pending = await login(1); await service.sendMfa(cookie(pending.cookie.value));
      const bound = (await admin.query("SELECT otp_process_id FROM auth_sessions WHERE id=$1",[pending.cookie.value.split('.')[0]])).rows[0].otp_process_id;
      assert.equal((await admin.query("SELECT purpose FROM verification_processes WHERE id=$1",[bound])).rows[0].purpose,"login_mfa");
      await assert.rejects(admin.query(`INSERT INTO manual_verification_requests(id,process_id,channel,contact_hash,reason,evidence_ref)
        SELECT gen_random_uuid(),id,'email',email_hash,'test','test-evidence' FROM verification_processes WHERE id=$1`,[bound]),/Registration verification purpose/);
      const registrationOtp = createVerificationService({pool:db,otpSecret,fingerprintSecret,policy:testPolicy,email:{async send(){throw new Error();}},whatsapp:{async send(){throw new Error();}},adminAuth:{secret:'',issuer:'test'}});
      // A credential for a registration context cannot enter the login verifier.
      const p = await registrationOtp.createProcess({email:'separate-purpose@example.test',ip:'127.0.0.1'});
      await assert.rejects(otp.sendOtp(p,{channel:'email',destination:'separate-purpose@example.test',ip:'127.0.0.1'}),VerificationError);
      await assert.rejects(verificationTransaction(db,(client)=>assertCandidateVerification(client,{processId:bound,token:'a'.repeat(43)},'bad')),VerificationError);
    });
    await t.test("rate limits persist across failures and protect known and unknown accounts before KDF", async () => {
      const limited = createLoginService({pool:db,secret,issuer:'h1-test-real-server',rateSecret:randomBytes(48).toString('hex'),
        policy:{...policy,accountLimit:2,globalLimit:3},otp});
      for(let i=0;i<2;i++) await assert.rejects(limited.login({email:'unknown-limit@example.test',password}),rejected('UNAUTHORIZED'));
      await assert.rejects(limited.login({email:'unknown-limit@example.test',password}),rejected('RATE_LIMITED'));
      await assert.rejects(limited.login({email:'h1-0@example.test',password}),rejected('RATE_LIMITED'));
    });
    await t.test("HTTP real login/session/logout uses cookies, rejects CSRF, privilege injection and token disclosure", async () => {
      const runtime = ()=>({service,origin:'https://hepipro.test'});
      const request = (action:string,body:unknown,header?:string)=>new Request(`https://hepipro.test/v1/auth/${action}`,{
        method:'POST',headers:{Origin:'https://hepipro.test','Content-Type':'application/json',...(header?{Cookie:header}:{})},body:JSON.stringify(body)});
      const logged = await handleAuth(request('login',{email:'h1-0@example.test',password}),'login',runtime);
      assert.equal(logged.status,200); const set=logged.headers.get('set-cookie')!; assert.ok(set.includes('Secure; HttpOnly; SameSite=Strict'));
      const header=set.split(';')[0]; const response=await logged.json(); assert.deepEqual(Object.keys(response),['state']);
      const me=await handleAuth(new Request('https://hepipro.test/v1/auth/session',{headers:{Cookie:header}}),'session',runtime);
      assert.equal(me.status,200);assert.equal((await me.json()).memberId,member.id);
      const forged=await handleAuth(request('login',{email:'h1-0@example.test',password,role:'Superadmin'}),'login',runtime);assert.equal(forged.status,400);
      const logout=await handleAuth(request('logout',{},header),'logout',runtime);assert.equal(logout.status,200);assert.ok(logout.headers.get('set-cookie')!.includes('Max-Age=0'));
      assert.equal((await handleAuth(new Request('https://hepipro.test/v1/auth/session',{headers:{Cookie:header}}),'session',runtime)).status,401);
    });
    await t.test("no plaintext credentials in audit; safe rollback refuses populated authentication data", async () => {
      const audit=JSON.stringify((await admin.query('SELECT * FROM auth_audit')).rows);
      assert.equal(audit.includes(password),false);assert.equal(audit.includes('scrypt$'),false);
      await assert.rejects(admin.query('UPDATE auth_audit SET reason=\'tampered\''),/cannot be modified/);
      await assert.rejects(admin.query(down),/rollback refused/);await admin.query('ROLLBACK');
    });
  } finally {
    await pool?.end();
    if(schema){await admin.query('ROLLBACK');await admin.query('SET search_path TO public');await admin.query(`DROP SCHEMA ${schema} CASCADE`);}
    await admin.end();
  }
});
