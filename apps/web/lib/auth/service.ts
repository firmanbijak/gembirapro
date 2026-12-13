import {GoogleAccountNotLinkedError} from './google-errors.ts';
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { createTrustedDeviceService, readTrustedDeviceCookie, type AccountRole, type ActiveSessionVerifier } from "../mfa/trusted-devices.ts";
import { normalizeContact, verificationTransaction, type createVerificationService } from "../verification/service.ts";
import { hashPassword, validPasswordInput, verifyPassword } from "./passwords.ts";
import { LoginError, SESSION_AUDIENCE, PRIMARY_AUDIENCE, digest, sessionCookie, sessionParts,
  privateSessionJwt, encryptContext, decryptContext, type ServerCookie } from "./primitives.ts";

type OtpService = ReturnType<typeof createVerificationService>;
type Identity = { member_id: string; email: string; password_hash: string | null; enabled: boolean; role: AccountRole;
  mfa_enabled: boolean; credential_version: string; updated_at: Date; credential_updated_at: string; superadmin: boolean };
type Session = { id: string; family_id: string; member_id: string; token_hash: Buffer; credential_version: string; state: string;
  authenticated_at: Date; expires_at: Date; mfa_method: string; mfa_verified_at: Date | null;
  primary_method?: "PASSWORD" | "EMAIL_CODE" | "ADMIN_CODE" | "GOOGLE"; trusted_device_id: string | null; otp_process_id: string | null; otp_credential_cipher: Buffer | null };
export type LoginPolicy = { sessionSeconds: number; pendingSeconds: number; freshMfaSeconds: number;
  windowSeconds: number; accountLimit: number; globalLimit: number; passwordMinLength: number };
export type LoginResult = { state: "ACTIVE" | "MFA_REQUIRED"; cookie: ServerCookie; deviceCookie?: ServerCookie };
export type AuthenticatedSession = Readonly<{ memberId: string; role: AccountRole; freshMfa: boolean; primaryMethod?: "PASSWORD"|"EMAIL_CODE"|"ADMIN_CODE"|"GOOGLE" }>;
const unix = (date: Date) => Math.floor(date.getTime() / 1000);

// Authorized onboarding/operations only. No public provisioning/role endpoint.
export async function provisionLoginCredential(pool: Pool, input: {
  memberId: string; email: string; password: string; contactVerificationRef: string; enabled: boolean;
}, passwordMinLength: number): Promise<void> {
  const email = normalizeContact("email", input.email);
  if (!Number.isSafeInteger(passwordMinLength) || passwordMinLength < 1 || passwordMinLength > 1024
      || !validPasswordInput(input.password) || input.password.length < passwordMinLength
      || !/^[1-9][0-9]{0,18}$/.test(input.memberId) || typeof input.enabled !== "boolean"
      || !input.contactVerificationRef?.trim() || Buffer.byteLength(input.contactVerificationRef) > 1000) throw new LoginError("INVALID_INPUT");
  const passwordHash = await hashPassword(input.password);
  await pool.query(`INSERT INTO login_credentials(member_id,email,password_hash,contact_verification_ref,enabled)
    VALUES($1,$2,$3,$4,$5)`, [input.memberId, email, passwordHash, input.contactVerificationRef, input.enabled]);
}

export function createLoginService(options: {
  pool: Pool; secret: string; issuer: string; rateSecret: string; policy: LoginPolicy; otp: OtpService;
}) {
  const { pool, secret, issuer, rateSecret, otp } = options;
  const policy = Object.freeze({ ...options.policy });
  if (Buffer.byteLength(secret) < 32 || Buffer.byteLength(rateSecret) < 32 || secret === rateSecret || !issuer) throw new LoginError("UNAVAILABLE");
  for (const key of ["sessionSeconds", "pendingSeconds", "freshMfaSeconds", "windowSeconds", "accountLimit", "globalLimit", "passwordMinLength"] as const) {
    if (!Number.isSafeInteger(policy[key]) || policy[key] < 1 || policy[key] > 2_147_483_646) throw new LoginError("UNAVAILABLE");
  }
  if (policy.passwordMinLength > 1024 || policy.pendingSeconds > policy.sessionSeconds) throw new LoginError("UNAVAILABLE");
  async function audit(db: PoolClient, event: string, memberId?: string, sessionId?: string, actor?: string, reason?: string) {
    await db.query("INSERT INTO auth_audit(event,member_id,session_id,actor_member_id,reason) VALUES($1,$2,$3,$4,$5)",
      [event, memberId ?? null, sessionId ?? null, actor ?? null, reason ?? null]);
  }
  async function identity(db: PoolClient, memberId: string): Promise<Identity> {
    const result = await db.query<Identity>(`SELECT c.*,c.updated_at::text AS credential_updated_at,EXISTS(SELECT 1 FROM verification_superadmins s
      WHERE s.member_id=c.member_id AND s.enabled) AS superadmin FROM login_credentials c WHERE member_id=$1 FOR SHARE OF c`, [memberId]);
    const row = result.rows[0]; if (!row?.enabled) throw new LoginError("UNAUTHORIZED");
    // Lock the current grant as well as credential settings, matching the MFA adapter contract.
    const grant = await db.query("SELECT member_id FROM verification_superadmins WHERE member_id=$1 AND enabled FOR SHARE", [memberId]);
    row.superadmin = !!grant.rows[0]; return row;
  }
  const role = (row: Identity): AccountRole => row.superadmin ? "Superadmin" : row.role;
  const requiresMfa = (row: Identity) => row.superadmin || row.role === "Finance" || row.mfa_enabled;
  async function validTrustedDevice(db: PoolClient, s: Session): Promise<boolean> {
    const current = await db.query("SELECT enabled,version FROM trusted_device_policy WHERE singleton FOR SHARE");
    if (!current.rows[0]?.enabled || !s.trusted_device_id) return false;
    const device = await db.query(`SELECT id FROM trusted_devices WHERE id=$1 AND member_id=$2 AND policy_version=$3
      AND revoked_at IS NULL AND expires_at>clock_timestamp()
      AND created_at>=(SELECT updated_at FROM login_credentials WHERE member_id=$2) FOR SHARE`, [s.trusted_device_id, s.member_id, current.rows[0].version]);
    return device.rowCount === 1;
  }
  async function loadSession(db: PoolClient, id: string, allowPending: boolean, lock: "SHARE" | "UPDATE" = "SHARE") {
    const first = await db.query<{ member_id: string; family_id: string }>("SELECT member_id,family_id FROM auth_sessions WHERE id=$1", [id]);
    if (!first.rows[0]) throw new LoginError("UNAUTHORIZED");
    const account = await identity(db, first.rows[0].member_id);
    if (lock === "UPDATE") await lockFamily(db, first.rows[0].family_id);
    const result = await db.query<Session>(`SELECT * FROM auth_sessions WHERE id=$1
      AND state<>'REVOKED' AND expires_at>clock_timestamp() FOR ${lock}`, [id]);
    const session = result.rows[0];
    if (!session || session.credential_version !== account.credential_version) throw new LoginError("UNAUTHORIZED");
    if (!allowPending) {
      if (session.state !== "ACTIVE") throw new LoginError("MFA_REQUIRED");
      if (requiresMfa(account) && !(session.primary_method === 'GOOGLE' && account.superadmin)) {
        if (session.mfa_method === "trusted_device") {
          if (!await validTrustedDevice(db, session)) throw new LoginError("MFA_REQUIRED");
        } else if (session.mfa_method !== "otp" || !session.mfa_verified_at) throw new LoginError("MFA_REQUIRED");
      }
    }
    return { session, account };
  }
  async function fromCookie(db: PoolClient, header: string | null, pending = false, lock: "SHARE" | "UPDATE" = "SHARE") {
    const parsed = sessionParts(header); const result = await loadSession(db, parsed.id, pending, lock);
    if (!timingSafeEqual(result.session.token_hash, digest(parsed.value))) throw new LoginError("UNAUTHORIZED");
    return result;
  }
  function sessionVerifier(allowPending: boolean): ActiveSessionVerifier {
    return { async assertActive(input, client) {
      const run = async (db: PoolClient) => {
        const { session, account } = await loadSession(db, input.sessionId, allowPending);
        if (session.member_id !== input.memberId) throw new LoginError("UNAUTHORIZED");
        return { memberId: session.member_id, role: role(account), mfaEnabled: requiresMfa(account),
          authenticatedAt: unix(session.authenticated_at), credentialUpdatedAt: account.credential_updated_at,
          ...(session.mfa_method === "otp" && session.mfa_verified_at ? { mfaVerifiedAt: unix(session.mfa_verified_at) } : {}) };
      };
      return client ? run(client) : verificationTransaction(pool, run);
    } };
  }
  const trustedOptions = { pool, freshMfaSeconds: policy.freshMfaSeconds };
  const trusted = createTrustedDeviceService({ ...trustedOptions,
    auth: { secret, issuer, audience: SESSION_AUDIENCE }, sessions: sessionVerifier(false) });
  const primaryTrusted = createTrustedDeviceService({ ...trustedOptions,
    auth: { secret, issuer, audience: PRIMARY_AUDIENCE }, sessions: sessionVerifier(true) });
  function jwt(s: Session, audience = SESSION_AUDIENCE) {
    return privateSessionJwt(secret, issuer, audience, { sub: s.member_id, sid: s.id, exp: unix(s.expires_at),
      auth_time: unix(s.authenticated_at), amr: [s.primary_method === "EMAIL_CODE" ? "email_code" : s.primary_method === "ADMIN_CODE" ? "recovery_code" : "pwd", ...(s.mfa_method === "otp" ? ["mfa"] : s.mfa_method === "trusted_device" ? ["trusted_device"] : [])],
      ...(s.mfa_method === "otp" && s.mfa_verified_at ? { mfa_at: unix(s.mfa_verified_at) } : {}) });
  }
  async function rate(email: string): Promise<boolean> {
    const key = (scope: string) => createHmac("sha256", rateSecret).update(scope).digest();
    const limits = [{ key: key("login:global"), limit: policy.globalLimit }, { key: key(`login:email:${email}`), limit: policy.accountLimit }]
      .sort((a, b) => Buffer.compare(a.key, b.key));
    return verificationTransaction(pool, async (db) => {
      let allowed = true;
      for (const bucket of limits) {
        const result = await db.query<{ hits: number }>(`INSERT INTO auth_rate_limits(key_hash,hits) VALUES($1,1)
          ON CONFLICT(key_hash) DO UPDATE SET hits=CASE WHEN auth_rate_limits.window_start<=clock_timestamp()-make_interval(secs=>$2)
            THEN 1 ELSE least(auth_rate_limits.hits+1,$3+1) END,
          window_start=CASE WHEN auth_rate_limits.window_start<=clock_timestamp()-make_interval(secs=>$2)
            THEN clock_timestamp() ELSE auth_rate_limits.window_start END RETURNING hits`, [bucket.key, policy.windowSeconds, bucket.limit]);
        if (result.rows[0].hits > bucket.limit) allowed = false;
      }
      if (!allowed) await audit(db, "LOGIN_LIMITED");
      return allowed;
    });
  }
  async function lockFamily(db: PoolClient, familyId: string) {
    await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [`login-family:${familyId}`]);
  }
  async function newSession(db: PoolClient, account: Identity, state: "PENDING" | "ACTIVE", seconds: number, familyId?: string) {
    const id = randomUUID(); const value = `${id}.${randomBytes(32).toString("base64url")}`;
    const result = await db.query<Session>(`INSERT INTO auth_sessions(id,member_id,token_hash,credential_version,state,expires_at,family_id)
      VALUES($1,$2,$3,$4,$5,clock_timestamp()+make_interval(secs=>$6),$7) RETURNING *`, [id, account.member_id, digest(value), account.credential_version, state, seconds, familyId ?? id]);
    return { row: result.rows[0], value };
  }
  async function revoke(db: PoolClient, s: Session) {
    await db.query("UPDATE auth_sessions SET state='REVOKED',revoked_at=clock_timestamp() WHERE id=$1 AND state<>'REVOKED'", [s.id]);
  }
  async function management(header: string | null) {
    return verificationTransaction(pool, async (db) => {
      const { session, account } = await fromCookie(db, header);
      if (!account.superadmin) throw new LoginError("FORBIDDEN");
      const active = await db.query("SELECT 1 FROM members WHERE id=$1 AND status='Aktif' FOR SHARE",[account.member_id]);
      if(!active.rows[0]) throw new LoginError("FORBIDDEN");
      return jwt(session);
    });
  }
  async function primaryLogin(db:PoolClient,account:Identity,previousCookie:string|null,method:"PASSWORD"|"EMAIL_CODE"|"ADMIN_CODE"|"GOOGLE"="PASSWORD"):Promise<LoginResult>{
        const created = await newSession(db, account, "PENDING", policy.pendingSeconds);
        if(method!=="PASSWORD")created.row=(await db.query<Session>("UPDATE auth_sessions SET primary_method=$2 WHERE id=$1 RETURNING *",[created.row.id,method])).rows[0];
        const decision = await primaryTrusted.evaluateLogin(jwt(created.row, PRIMARY_AUDIENCE), previousCookie, db);
        let state: LoginResult["state"] = "MFA_REQUIRED";
        // Owner decision: verified Google login opens the Superadmin dashboard;
        // this does not grant a fresh MFA proof for sensitive operations.
        if (decision.satisfied || (method === 'GOOGLE' && account.superadmin)) {
          const trustedId = decision.via === "trusted_device" ? readTrustedDeviceCookie(previousCookie)!.split(".")[0] : null;
          const updated = await db.query<Session>(`UPDATE auth_sessions SET state='ACTIVE',mfa_method=$2,trusted_device_id=$3,
            expires_at=clock_timestamp()+make_interval(secs=>$4) WHERE id=$1 RETURNING *`,
          [created.row.id, trustedId ? "trusted_device" : "none", trustedId, policy.sessionSeconds]);
          created.row = updated.rows[0]; state = "ACTIVE";
        }
        // Prevent fixation: only possession of the previous opaque cookie can revoke it.
        try {
          const old = sessionParts(previousCookie);
          const prior = await db.query<{family_id:string}>("SELECT family_id FROM auth_sessions WHERE id=$1 AND token_hash=$2",[old.id,digest(old.value)]);
          if (prior.rows[0]) {
            await lockFamily(db, prior.rows[0].family_id);
            await db.query("UPDATE auth_sessions SET state='REVOKED',revoked_at=clock_timestamp() WHERE family_id=$1 AND state<>'REVOKED'", [prior.rows[0].family_id]);
          }
        } catch (error) { if (!(error instanceof LoginError)) throw error; }
        await audit(db, state === "ACTIVE" ? "LOGIN_ACTIVE" : "LOGIN_PENDING", account.member_id, created.row.id);
        return { state, cookie: sessionCookie(created.value, created.row.expires_at) };
  }
  return {
    async limitGoogleLogin(subject:string,email:string|null){
      const account=(await pool.query<{email:string}>(`SELECT c.email FROM login_credentials c
        LEFT JOIN google_oauth_links l ON l.member_id=c.member_id WHERE l.subject=$1 OR c.email=$2
        ORDER BY (l.subject=$1) DESC NULLS LAST LIMIT 1`,[subject,email])).rows[0];
      if(!await rate(account?.email??'google:'+digest(subject).toString('hex')))throw new LoginError('RATE_LIMITED');
    },
    // Internal OIDC bridge. Caller validates Google and consumes its state in
    // this SAME transaction. Browser inputs never call this method directly.
    async loginWithGoogle(db:PoolClient,subject:string):Promise<LoginResult>{
      const link=await db.query<{member_id:string}>(
        'SELECT member_id FROM google_oauth_links WHERE subject=$1 FOR SHARE',[subject]);
      if(!link.rows[0])throw new GoogleAccountNotLinkedError();
      const account=await identity(db,link.rows[0].member_id);
      if(!(await db.query("SELECT 1 FROM members WHERE id=$1 AND status='Aktif' FOR SHARE",[account.member_id])).rowCount)
        throw new LoginError('FORBIDDEN');
      // Do not accept a Trusted Device cookie across the external redirect.
      return primaryLogin(db,account,null,'GOOGLE');
    },
    async login(input: { email: string; password: string }, previousCookie: string | null = null): Promise<LoginResult> {
      let email: string;
      try { email = normalizeContact("email", input.email); } catch { throw new LoginError("INVALID_INPUT"); }
      const password = input.password;
      if (!validPasswordInput(password)) throw new LoginError("INVALID_INPUT");
      if (!await rate(email)) throw new LoginError("RATE_LIMITED");
      const found = await pool.query<{ member_id: string; password_hash: string | null }>("SELECT member_id,password_hash FROM login_credentials WHERE email=$1", [email]);
      const matched = await verifyPassword(password, found.rows[0]?.password_hash ?? null);
      if (!matched) {
        await verificationTransaction(pool, (db) => audit(db, "LOGIN_REJECTED")); throw new LoginError("UNAUTHORIZED");
      }
      return verificationTransaction(pool, async (db) => {
        const account = await identity(db, found.rows[0].member_id);
        if (account.password_hash !== found.rows[0].password_hash) throw new LoginError("UNAUTHORIZED");
        return primaryLogin(db,account,previousCookie);
      });
    },
    // Internal bridge only: consume a real current OTP proof in its existing transaction.
    async loginWithCode(db:PoolClient,proofId:string,previousCookie:string|null):Promise<LoginResult>{
      const bound=(await db.query<{id:string;member_id:string;process_id:string;source:string;credential_version:string;email:string;contact_verification_ref:string}>(
        `SELECT r.*,c.email,c.contact_verification_ref FROM account_access_requests r JOIN candidate_verification_proofs p ON p.process_id=r.process_id
         JOIN verification_processes v ON v.id=p.process_id JOIN login_credentials c ON c.member_id=r.member_id
         WHERE p.id=$1 AND p.method=CASE r.source WHEN 'SUPERADMIN' THEN 'ADMIN_ACCESS_CODE' ELSE 'EMAIL_OTP' END AND p.expires_at>clock_timestamp()
         AND v.purpose='member_access' AND v.email_hash=r.contact_hash AND r.purpose='LOGIN' AND r.kind<>'PASSWORD_RECOVERY' AND r.state='SENT'
         AND p.challenge_id=r.challenge_id AND NOT EXISTS(SELECT 1 FROM account_access_consumptions used WHERE used.process_id=r.process_id)`,[proofId])).rows[0];
      if(!bound)throw new LoginError('UNAUTHORIZED');
      if(!bound.contact_verification_ref.trim()&&bound.source!=='EMAIL')throw new LoginError('UNAUTHORIZED');
      if(!(await db.query("SELECT 1 FROM members WHERE id=$1 AND status='Aktif' FOR SHARE",[bound.member_id])).rowCount)throw new LoginError('UNAUTHORIZED');
      // Direct signup did not verify this Email. Upgrade the contact only from
      // a real Email OTP, before issuing a session at the new credential version.
      if(bound.source==='EMAIL'){
        const verified=(await db.query<{credential_version:string}>(`UPDATE login_credentials SET contact_verification_ref=$2
          WHERE member_id=$1 AND contact_verification_ref='' AND role='Member' AND credential_version=$3
          RETURNING credential_version`,[bound.member_id,'email-otp:'+proofId,bound.credential_version])).rows[0];
        if(verified){
          await db.query('UPDATE account_access_requests SET credential_version=$2 WHERE id=$1',[bound.id,verified.credential_version]);
          bound.credential_version=verified.credential_version;
        }
      }
      const account=await identity(db,bound.member_id);
      if(account.superadmin||!['Member','Stokis','Master Stokis'].includes(account.role)||account.email!==bound.email||account.credential_version!==bound.credential_version)throw new LoginError('UNAUTHORIZED');
      const current=(await db.query("SELECT id FROM account_access_requests WHERE id=$1 AND process_id=$2 AND state='SENT' FOR UPDATE",[bound.id,bound.process_id])).rowCount;
      if(!current)throw new LoginError('UNAUTHORIZED');
      const result=await primaryLogin(db,account,previousCookie,bound.source==='SUPERADMIN'?'ADMIN_CODE':'EMAIL_CODE');
      await db.query('INSERT INTO account_access_consumptions(proof_id,process_id,request_id,session_id) VALUES($1,$2,$3,$4)',[proofId,bound.process_id,bound.id,result.cookie.value.split('.')[0]]);
      await db.query("UPDATE account_access_requests SET state='CONSUMED' WHERE id=$1",[bound.id]);
      await db.query("INSERT INTO account_access_audit(member_id,request_id,event) VALUES($1,$2,'LOGIN_CODE_USED')",[bound.member_id,bound.id]);
      return result;
    },
    async sendMfa(header: string | null) {
      const bound = await verificationTransaction(pool, async (db) => {
        const { session, account } = await fromCookie(db, header, true, "UPDATE");
        const consumed = session.otp_process_id ? await db.query("SELECT 1 FROM login_mfa_consumptions WHERE process_id=$1", [session.otp_process_id]) : null;
        if (!session.otp_process_id || consumed?.rowCount) {
          const process = await otp.createProcess({ email: account.email, subjectRef: `login-mfa:${session.id}`, ip: "::" }, db);
          session.otp_process_id = process.processId;
          session.otp_credential_cipher = encryptContext(secret, session.id, process.token);
          await db.query("UPDATE auth_sessions SET otp_process_id=$2,otp_credential_cipher=$3 WHERE id=$1",
            [session.id, process.processId, session.otp_credential_cipher]);
        }
        return { credential: { processId: session.otp_process_id!, token: decryptContext(secret, session.id, session.otp_credential_cipher!) }, email: account.email };
      });
      // A shared HTTP bucket is intentional: never trust spoofable IP/UA headers.
      return otp.sendOtp(bound.credential, { channel: "email", destination: bound.email, ip: "::" });
    },
    async verifyMfa(header: string | null, input: { challengeId: string; code: string; rememberDevice: boolean }): Promise<LoginResult> {
      if (typeof input.rememberDevice !== "boolean") throw new LoginError("INVALID_INPUT");
      const snapshot = { ...input };
      const before = await verificationTransaction(pool, async (db) => {
        const { session } = await fromCookie(db, header, true);
        if (!session.otp_process_id || !session.otp_credential_cipher) throw new LoginError("UNAUTHORIZED");
        return { id: session.id, credential: { processId: session.otp_process_id,
          token: decryptContext(secret, session.id, session.otp_credential_cipher) } };
      });
      let result: LoginResult | undefined;
      await otp.verifyOtp(before.credential, { challengeId: snapshot.challengeId, code: snapshot.code, ip: "::" }, async (db, proofId) => {
        const { session: old, account } = await fromCookie(db, header, true, "UPDATE");
        if (old.id !== before.id || old.otp_process_id !== before.credential.processId) throw new LoginError("UNAUTHORIZED");
        const created = await newSession(db, account, "ACTIVE", policy.sessionSeconds, old.family_id);
        if(old.primary_method&&old.primary_method!=="PASSWORD")created.row=(await db.query<Session>("UPDATE auth_sessions SET primary_method=$2 WHERE id=$1 RETURNING *",[created.row.id,old.primary_method])).rows[0];
        await db.query("UPDATE auth_sessions SET otp_process_id=NULL,otp_credential_cipher=NULL WHERE id=$1", [old.id]);
        const updated = await db.query<Session>(`UPDATE auth_sessions SET mfa_method='otp',mfa_verified_at=clock_timestamp(),
          otp_process_id=$2,otp_credential_cipher=$3 WHERE id=$1 RETURNING *`,
        [created.row.id, old.otp_process_id, encryptContext(secret, created.row.id, before.credential.token)]);
        // Transfer the unique context binding without exposing the credential.
        created.row = updated.rows[0];
        await db.query("INSERT INTO login_mfa_consumptions(proof_id,process_id,session_id) VALUES($1,$2,$3)", [proofId, before.credential.processId, created.row.id]);
        await revoke(db, old);
        let deviceCookie: ServerCookie | undefined;
        if (snapshot.rememberDevice) {
          const devicePolicy = await db.query("SELECT enabled FROM trusted_device_policy WHERE singleton FOR SHARE");
          if (devicePolicy.rows[0]?.enabled) {
            const remembered = await trusted.rememberDevice(jwt(created.row), true, db);
            deviceCookie = remembered?.cookie;
          }
        }
        await audit(db, "MFA_ACTIVE", account.member_id, created.row.id);
        result = { state: "ACTIVE", cookie: sessionCookie(created.value, created.row.expires_at), ...(deviceCookie ? { deviceCookie } : {}) };
      });
      if (!result) throw new LoginError("UNAVAILABLE");
      return result;
    },
    // Internal commerce operations reuse the SAME live session checks and locks.
    // The callback commits atomically with authorization, including revoke/role changes.
    async withSession<T>(header: string | null,
      action: (db: PoolClient, principal: AuthenticatedSession) => Promise<T>, client?: PoolClient): Promise<T> {
      const run = async (db: PoolClient) => {
        const { session, account } = await fromCookie(db, header);
        return action(db, Object.freeze({ memberId: account.member_id, role: role(account), primaryMethod:session.primary_method??"PASSWORD",
          freshMfa: session.mfa_method === "otp" && !!session.mfa_verified_at
            && unix(session.mfa_verified_at) >= Math.floor(Date.now() / 1000) - policy.freshMfaSeconds }));
      };
      return client ? run(client) : verificationTransaction(pool, run);
    },
    async authenticate(header: string | null) {
      return verificationTransaction(pool, async (db) => {
        const { session, account } = await fromCookie(db, header);
        return { memberId: account.member_id, role: role(account),
          permissions: account.superadmin ? ["profile:self", "trusted_device:manage", "mfa:manage"] : ["profile:self"],
          expiresAt: session.expires_at, mfaMethod: session.mfa_method };
      });
    },
    async logout(header: string | null) {
      const parsed = sessionParts(header);
      await verificationTransaction(pool, async (db) => {
        const current = await db.query<Session>("SELECT * FROM auth_sessions WHERE id=$1 AND token_hash=$2", [parsed.id, digest(parsed.value)]);
        const s = current.rows[0];
        if (s) {
          await lockFamily(db, s.family_id);
          const changed=await db.query("UPDATE auth_sessions SET state='REVOKED',revoked_at=clock_timestamp() WHERE family_id=$1 AND state<>'REVOKED'",[s.family_id]);
          if(changed.rowCount) await audit(db,"LOGOUT",s.member_id,s.id);
        }
      });
    },
    async updateTrustedPolicy(header: string | null, input: { enabled: boolean; validityDays: 7 | 30 | 90; reason: string }) {
      return trusted.updatePolicy(await management(header), input);
    },
    async revokeTrustedDevice(header: string | null, deviceId: string, reason: string) {
      return trusted.revokeDevice(await management(header), deviceId, reason);
    },
    async setMfaEnabled(header: string | null, memberId: string, enabled: boolean, reason: string) {
      if (!/^[1-9][0-9]{0,18}$/.test(memberId) || typeof enabled !== "boolean" || !reason?.trim() || Buffer.byteLength(reason)>1000) throw new LoginError("INVALID_INPUT");
      const authorization = await management(header); await trusted.requireFreshMfa(authorization);
      await verificationTransaction(pool, async (db) => {
        const actor = await fromCookie(db, header);
        if (!actor.account.superadmin) throw new LoginError("FORBIDDEN");
        if (actor.session.mfa_method !== "otp" || !actor.session.mfa_verified_at
            || unix(actor.session.mfa_verified_at) < Math.floor(Date.now()/1000)-policy.freshMfaSeconds) throw new LoginError("MFA_REQUIRED");
        const target = await identity(db, memberId);
        if (!enabled && (target.superadmin || target.role === "Finance")) throw new LoginError("FORBIDDEN");
        await db.query("UPDATE login_credentials SET mfa_enabled=$2 WHERE member_id=$1", [memberId, enabled]);
        await audit(db, "MFA_POLICY_CHANGED", memberId, actor.session.id, actor.account.member_id, reason);
      });
    },
  };
}
