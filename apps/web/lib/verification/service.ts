import { createHash, createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import type { createLoginService } from "../auth/service.ts";
import { LoginError } from "../auth/primitives.ts";
import { isIP } from "node:net";
import type { Pool, PoolClient } from "pg";
import { authenticateMember, AuthError, type AuthOptions } from "../member-api/auth.ts";
import { consentSubjectHash } from "../registration/consent.ts";

export type Channel = "email" | "whatsapp";
export type ProcessCredential = Readonly<{ processId: string; token: string }>;
export type OtpAdapter = {
  send(input: { destination: string; code: string; challengeId: string; signal: AbortSignal }): Promise<void>;
};
export type VerificationPolicy = {
  digits: number; processSeconds: number; otpSeconds: number; proofSeconds: number;
  manualProofSeconds: number; maxAttempts: number; cooldownSeconds: number;
  windowSeconds: number; sendLimit: number; verifyLimit: number; deliveryTimeoutMs: number;
};
export class VerificationError extends Error {
  readonly code: "INVALID_INPUT" | "UNAVAILABLE" | "RATE_LIMITED" | "INVALID_CODE" | "INVALID_PROOF";
  constructor(code: VerificationError["code"]) { super(code); this.code = code; }
}
const hash = (value: string) => createHash("sha256").update(value).digest();
const uuid = (value: unknown): value is string => typeof value === "string"
  && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
export function validateCredential(value: ProcessCredential): void {
  if (!value || !uuid(value.processId) || typeof value.token !== "string"
      || !/^[A-Za-z0-9_-]{43}$/.test(value.token)) throw new VerificationError("INVALID_PROOF");
}
export function normalizeContact(channel: Channel, value: string): string {
  if (typeof value !== "string") throw new VerificationError("INVALID_INPUT");
  // Preserve local-part case; do not merge identities using provider-specific rules.
  if (channel === "email" && /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,63}$/.test(value)
      && Buffer.byteLength(value) <= 254) {
    const at = value.lastIndexOf("@");
    return value.slice(0, at + 1) + value.slice(at + 1).toLowerCase();
  }
  if (channel === "whatsapp" && /^\+[1-9][0-9]{7,14}$/.test(value)) return value;
  throw new VerificationError("INVALID_INPUT");
}
// Shared contact identity protocol; no provider-specific address merging.
export function verificationContactHash(secret: string, channel: Channel, contact: string): Buffer {
  if (Buffer.byteLength(secret) < 32) throw new VerificationError('UNAVAILABLE');
  return createHmac('sha256', secret).update(JSON.stringify([channel, normalizeContact(channel, contact)])).digest();
}
function text(value: string): void {
  if (typeof value !== "string" || !value.trim() || Buffer.byteLength(value) > 1000 || value.includes("\0")) {
    throw new VerificationError("INVALID_INPUT");
  }
}
export function validatePolicy(policy: VerificationPolicy): void {
  for (const key of ["digits", "processSeconds", "otpSeconds", "proofSeconds", "manualProofSeconds",
    "maxAttempts", "cooldownSeconds", "windowSeconds", "sendLimit", "verifyLimit", "deliveryTimeoutMs"] as const) {
    const value = policy[key];
    if (!Number.isSafeInteger(value) || value < 1 || value > 2_147_483_646) throw new VerificationError("UNAVAILABLE");
  }
  if (policy.digits < 6 || policy.digits > 10 || policy.maxAttempts > 20
      || policy.otpSeconds > policy.processSeconds || policy.proofSeconds > policy.processSeconds
      || policy.manualProofSeconds > policy.processSeconds || policy.deliveryTimeoutMs > 30_000) {
    throw new VerificationError("UNAVAILABLE");
  }
}
export async function verificationTransaction<T>(pool: Pool, action: (db: PoolClient) => Promise<T>): Promise<T> {
  const db = await pool.connect();
  try { await db.query("BEGIN"); const result = await action(db); await db.query("COMMIT"); return result; }
  catch (error) { await db.query("ROLLBACK"); throw error; }
  finally { db.release(); }
}
type ProcessRow = { id: string; subject_hash: Buffer; credential_hash: Buffer; email_hash: Buffer;
  whatsapp_hash: Buffer | null; expires_at: Date; now: Date; consumed: boolean; purpose?: string };
export async function lockVerificationProcess(db: PoolClient, credential: ProcessCredential,
  subjectRef?: string, allowConsumed = false): Promise<ProcessRow> {
  validateCredential(credential);
  const found = await db.query<ProcessRow>(`SELECT p.*,clock_timestamp() AS now,
    EXISTS(SELECT 1 FROM registration_verifications r WHERE r.process_id=p.id) AS consumed
    FROM verification_processes p WHERE p.id=$1 FOR UPDATE OF p`, [credential.processId]);
  const row = found.rows[0];
  if (!row || !timingSafeEqual(row.credential_hash, hash(credential.token))
      || (subjectRef !== undefined && row.subject_hash.toString("hex") !== consentSubjectHash(subjectRef))
      || row.expires_at <= row.now || (!allowConsumed && row.consumed)) throw new VerificationError("INVALID_PROOF");
  return row;
}
async function audit(db: PoolClient, processId: string, event: string, challengeId?: string): Promise<void> {
  await db.query("INSERT INTO verification_audit(process_id,event,challenge_id) VALUES($1,$2,$3)",
    [processId, event, challengeId ?? null]);
}

export function createVerificationService(options: {
  pool: Pool; otpSecret: string; fingerprintSecret: string; policy: VerificationPolicy;
  email: OtpAdapter; whatsapp: OtpAdapter; adminAuth: Pick<AuthOptions, "secret" | "issuer">;
  purpose?: "registration" | "login_mfa" | "crm_capture" | "member_access" | "account_email";
  operatorDelivery?: boolean;
}) {
  const { pool } = options;
  const policy = Object.freeze({ ...options.policy });
  validatePolicy(policy);
  if (Buffer.byteLength(options.otpSecret) < 32 || Buffer.byteLength(options.fingerprintSecret) < 32
      || options.otpSecret === options.fingerprintSecret) throw new VerificationError("UNAVAILABLE");
  // Capture immutable server configuration, never request-supplied secrets/policy.
  const otpSecret = options.otpSecret; const fingerprintSecret = options.fingerprintSecret;
  const adminAuth = Object.freeze({ ...options.adminAuth });
  const adapters = { email: options.email, whatsapp: options.whatsapp };
  const purpose = options.purpose ?? "registration", operatorDelivery=options.operatorDelivery===true;
  if(operatorDelivery&&purpose!=="member_access")throw new VerificationError("UNAVAILABLE");
  if (!["registration", "login_mfa", "crm_capture", "member_access", "account_email"].includes(purpose)) throw new VerificationError("UNAVAILABLE");
  const checkPurpose = (row: ProcessRow) => {
    if ((row.purpose ?? "registration") !== purpose) throw new VerificationError("INVALID_PROOF");
  };
  const fingerprint = (kind: string, value: string) => createHmac("sha256", fingerprintSecret)
    .update(JSON.stringify([kind, value])).digest();
  const verifier = (id: string, processId: string, channel: Channel, contact: Buffer, code: string) =>
    createHmac("sha256", otpSecret).update(JSON.stringify(purpose === "registration"
      ? [id, processId, channel, contact.toString("hex"), code]
      : [purpose, id, processId, channel, contact.toString("hex"), code])).digest();

  async function rate(db: PoolClient, processId: string, channel: Channel, contact: Buffer, ip: string,
    operation: "create" | "send" | "verify" | "manual"): Promise<boolean> {
    if (!isIP(ip)) throw new VerificationError("INVALID_INPUT");
    // Combined keys survive channel switches and new processes for the same contact/IP.
    const keys = [fingerprint(`rate:${operation}:process`, processId),
      fingerprint(`rate:${operation}:contact`, contact.toString("hex")),
      fingerprint(`rate:${operation}:ip`, ip), fingerprint(`rate:${operation}:channel`, `${processId}:${channel}`)]
      .sort(Buffer.compare);
    let allowed = true;
    const limit = operation === "verify" ? policy.verifyLimit : policy.sendLimit;
    for (const key of keys) {
      const result = await db.query<{ hits: number }>(`INSERT INTO verification_rate_limits(key_hash,hits) VALUES($1,1)
        ON CONFLICT(key_hash) DO UPDATE SET
        hits=CASE WHEN verification_rate_limits.window_start <= clock_timestamp()-make_interval(secs=>$2)
          THEN 1 ELSE least(verification_rate_limits.hits+1,$3+1) END,
        window_start=CASE WHEN verification_rate_limits.window_start <= clock_timestamp()-make_interval(secs=>$2)
          THEN clock_timestamp() ELSE verification_rate_limits.window_start END,
        last_hit_at=clock_timestamp() RETURNING hits`, [key, policy.windowSeconds, limit]);
      if (result.rows[0].hits > limit) allowed = false;
    }
    return allowed;
  }
  async function insertProof(db: PoolClient, processId: string, method: string, sourceId: string, seconds: number) {
    const proofId = randomUUID();
    await db.query(`INSERT INTO candidate_verification_proofs(id,process_id,method,challenge_id,manual_request_id,expires_at)
      SELECT $1,id,$3,$4,$5,least(expires_at,clock_timestamp()+make_interval(secs=>$6))
      FROM verification_processes WHERE id=$2`,
    [proofId, processId, method, method === "MANUAL" ? null : sourceId, method === "MANUAL" ? sourceId : null, seconds]);
    return proofId;
  }
  function contactFor(row: ProcessRow, channel: Channel): Buffer {
    const value = channel === "email" ? row.email_hash : channel === "whatsapp" ? row.whatsapp_hash : null;
    if (!value) throw new VerificationError("INVALID_INPUT");
    return value;
  }
  async function requireSuperadmin(db: PoolClient, authorization: string | null): Promise<string> {
    const id = authenticateMember(authorization, { secret: adminAuth.secret, issuer: adminAuth.issuer,
      audience: "hepipro-superadmin-verification" });
    // Inspect MFA only after the complete JWT signature/issuer/audience/expiry check.
    // The trusted issuer must assert MFA; no token issuer or MFA bypass is provided here.
    const claims = JSON.parse(Buffer.from(authorization!.split(".")[1], "base64url").toString("utf8")) as { amr?: unknown };
    if (!Array.isArray(claims.amr) || !claims.amr.includes("mfa")) throw new AuthError("Unauthorized");
    const row = await db.query(`SELECT s.member_id FROM verification_superadmins s JOIN members m ON m.id=s.member_id
      WHERE s.member_id=$1 AND s.enabled AND m.status='Aktif' FOR SHARE OF s,m`, [id]);
    if (!row.rows[0]) throw new AuthError("Unauthorized");
    return id;
  }
  type ManualDecision={requestId:string;decision:"Approved"|"Rejected";reason:string;evidenceRef:string};
  async function decideManualRecord(db:PoolClient,actor:string,input:ManualDecision,recheck:()=>void){
    const {requestId,decision,reason,evidenceRef}=input;
    if(!uuid(requestId)||!["Approved","Rejected"].includes(decision))throw new VerificationError("INVALID_INPUT");
    text(reason);text(evidenceRef);
        const found = await db.query("SELECT process_id FROM manual_verification_requests WHERE id=$1", [requestId]);
        if (!found.rows[0]) throw new VerificationError("INVALID_INPUT");
        const processId = found.rows[0].process_id as string;
        const process = await db.query(`SELECT id FROM verification_processes p WHERE id=$1 AND expires_at>clock_timestamp()
          AND NOT EXISTS(SELECT 1 FROM registration_verifications r WHERE r.process_id=p.id) FOR UPDATE`, [processId]);
        if (!process.rows[0]) throw new VerificationError("INVALID_PROOF");
        recheck();
        const changed = await db.query(`UPDATE manual_verification_requests SET status=$2,decision_reason=$3,
          reviewed_evidence_ref=$4,decided_by=$5,decided_at=clock_timestamp()
          WHERE id=$1 AND status='Pending' RETURNING id`, [requestId, decision, reason, evidenceRef, actor]);
        if (!changed.rows[0]) throw new VerificationError("INVALID_PROOF");
        if (decision === "Approved") await insertProof(db, processId, "MANUAL", requestId, policy.manualProofSeconds);
        return { status: decision };
  }
  return {
    // subjectRef may only come from a trusted server issuer; otherwise generate one.
    // This internal method is not an HTTP endpoint and does not trust browser subject IDs.
    async createProcess(input: { email: string; whatsapp?: string; subjectRef?: string; ip: string }, client?: PoolClient) {
      const email = normalizeContact("email", input.email);
      const phone = input.whatsapp === undefined ? null : normalizeContact("whatsapp", input.whatsapp);
      const processId = randomUUID(); const token = randomBytes(32).toString("base64url");
      const subjectRef = input.subjectRef ?? `candidate:${processId}`;
      const subjectHash = Buffer.from(consentSubjectHash(subjectRef), "hex");
      const contact = verificationContactHash(fingerprintSecret, 'email', email);
      const action = async (db: PoolClient) => {
        if (!await rate(db, processId, "email", contact, input.ip, "create")) return false;
        await db.query(`INSERT INTO verification_processes(id,subject_hash,credential_hash,email_hash,whatsapp_hash,expires_at${purpose !== "registration" ? ",purpose" : ""})
          VALUES($1,$2,$3,$4,$5,clock_timestamp()+make_interval(secs=>$6)${purpose !== "registration" ? ",$7" : ""})`,
        [processId, subjectHash, hash(token), contact, phone ? fingerprint("whatsapp", phone) : null, policy.processSeconds, ...(purpose !== 'registration' ? [purpose] : [])]);
        // Default registration INSERT stays compatible with older test schemas.
        // Login MFA creates its process with an explicit purpose from the outset.
        await audit(db, processId, "PROCESS_CREATED"); return true;
      };
      const created = client ? await action(client) : await verificationTransaction(pool, action);
      if (!created) throw new VerificationError("RATE_LIMITED");
      return Object.freeze({ processId, token, subjectRef });
    },
    async sendOtp(credential: ProcessCredential, input: { channel: Channel; destination: string; ip: string }) {
      const snapshot = Object.freeze({ ...credential });
      const { channel, ip } = input; const destination = normalizeContact(channel, input.destination);
      const contact = verificationContactHash(fingerprintSecret, channel, destination); const id = randomUUID();
      const code = String(randomInt(0, 10 ** policy.digits)).padStart(policy.digits, "0");
      const outcome = await verificationTransaction(pool, async (db) => {
        const row = await lockVerificationProcess(db, snapshot);
        checkPurpose(row);
        if (!timingSafeEqual(contactFor(row, channel), contact)) throw new VerificationError("INVALID_INPUT");
        const allowed = await rate(db, row.id, channel, contact, ip, "send");
        const recent = await db.query(`SELECT 1 FROM otp_challenges WHERE process_id=$1
          AND created_at>clock_timestamp()-make_interval(secs=>$2)`, [row.id, policy.cooldownSeconds]);
        if (!allowed || recent.rowCount) return false;
        await db.query("UPDATE otp_challenges SET status='superseded' WHERE process_id=$1 AND channel=$2 AND status IN ('pending','sent')", [row.id, channel]);
        await db.query(`INSERT INTO otp_challenges(id,process_id,channel,contact_hash,verifier,status,max_attempts,expires_at)
          VALUES($1,$2,$3,$4,$5,'pending',$6,least($7,clock_timestamp()+make_interval(secs=>$8)))`,
        [id, row.id, channel, contact, verifier(id, row.id, channel, contact, code), policy.maxAttempts, row.expires_at, policy.otpSeconds]);
        await audit(db, row.id, "OTP_PENDING", id); return true;
      });
      if (!outcome) throw new VerificationError("RATE_LIMITED");
      let delivered = false;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), policy.deliveryTimeoutMs);
      try {
        await Promise.race([adapters[channel].send({ destination, code, challengeId: id, signal: controller.signal }),
          new Promise<never>((_, reject) => controller.signal.addEventListener("abort",
            () => reject(new VerificationError("UNAVAILABLE")), { once: true }))]);
        delivered = true;
      } catch { /* Ambiguous delivery is never accepted as sent. No provider details in errors. */ }
      finally { clearTimeout(timer); controller.abort(); }
      const accepted = await verificationTransaction(pool, async (db) => {
        const row = await lockVerificationProcess(db, snapshot);
        const changed = await db.query(`UPDATE otp_challenges SET status=$2,
          sent_at=CASE WHEN $2='sent' THEN clock_timestamp() ELSE NULL END
          WHERE id=$1 AND status='pending' AND expires_at>clock_timestamp() RETURNING id`, [id, delivered ? "sent" : "failed"]);
        if (changed.rowCount) await audit(db, row.id, delivered ? "OTP_SENT" : "OTP_FAILED", id);
        return delivered && changed.rowCount === 1;
      });
      if (!accepted) throw new VerificationError("UNAVAILABLE");
      return { challengeId: id }; // Never return the OTP.
    },
    async verifyOtp(credential: ProcessCredential, input: { challengeId: string; code: string; ip: string },
      onVerified?: (db: PoolClient, proofId: string) => Promise<void>) {
      if (!uuid(input.challengeId) || typeof input.code !== "string" || input.code.length > 100) throw new VerificationError("INVALID_CODE");
      const { challengeId, code, ip } = input; const snapshot = { ...credential };
      const outcome = await verificationTransaction(pool, async (db) => {
        const row = await lockVerificationProcess(db, snapshot);
        checkPurpose(row);
        const found = await db.query<{ id: string; channel: Channel; contact_hash: Buffer; verifier: Buffer;
          status: string; attempts: number; max_attempts: number; expired: boolean }>(
          "SELECT *,expires_at<=clock_timestamp() AS expired FROM otp_challenges WHERE id=$1 AND process_id=$2 FOR UPDATE",
          [challengeId, row.id]);
        const challenge = found.rows[0];
        const allowed = await rate(db, row.id, challenge?.channel ?? "email", challenge?.contact_hash ?? row.email_hash, ip, "verify");
        if (!allowed || !challenge || challenge.status !== "sent") {
          await audit(db, row.id, "OTP_REJECTED", challenge?.id);
          return !allowed ? "RATE_LIMITED" as const : "INVALID_CODE" as const;
        }
        const valid = !challenge.expired && challenge.attempts < challenge.max_attempts
          && timingSafeEqual(challenge.contact_hash, contactFor(row, challenge.channel))
          && timingSafeEqual(challenge.verifier, verifier(challenge.id, row.id, challenge.channel, challenge.contact_hash, code));
        await db.query(`UPDATE otp_challenges SET attempts=least(attempts+1,max_attempts),
          status=CASE WHEN $2 THEN 'verified' WHEN expires_at<=clock_timestamp() THEN 'expired'
            WHEN attempts+1>=max_attempts THEN 'locked' ELSE 'sent' END,
          verified_at=CASE WHEN $2 THEN clock_timestamp() ELSE NULL END WHERE id=$1`, [challengeId, valid]);
        const proofId = valid ? await insertProof(db, row.id, operatorDelivery ? "ADMIN_ACCESS_CODE" : challenge.channel === "email" ? "EMAIL_OTP" : "WHATSAPP_OTP", challenge.id, policy.proofSeconds) : null;
        await audit(db, row.id, valid ? "OTP_VERIFIED" : "OTP_REJECTED", challengeId);
        if (proofId && onVerified) await onVerified(db, proofId);
        return valid ? null : "INVALID_CODE" as const;
      });
      // Throw after commit so failed attempts and limit counters cannot roll back.
      if (outcome) throw new VerificationError(outcome);
      return { verified: true as const };
    },
    async requestManual(credential: ProcessCredential, input: {
      channel: Channel; reason: string; evidenceRef: string; ip: string;
    }) {
      const snapshot = { ...credential }; const { channel, reason, evidenceRef, ip } = input;
      text(reason); text(evidenceRef);
      const result = await verificationTransaction(pool, async (db) => {
        const row = await lockVerificationProcess(db, snapshot); const contact = contactFor(row, channel);
        if ((row.purpose ?? "registration") !== "registration") throw new VerificationError("INVALID_PROOF");
        if (!await rate(db, row.id, channel, contact, ip, "manual")) return null;
        const pending = await db.query("SELECT id FROM manual_verification_requests WHERE process_id=$1 AND status='Pending'", [row.id]);
        if (pending.rows[0]) return pending.rows[0].id as string;
        const id = randomUUID();
        await db.query(`INSERT INTO manual_verification_requests(id,process_id,channel,contact_hash,reason,evidence_ref)
          VALUES($1,$2,$3,$4,$5,$6)`, [id, row.id, channel, contact, reason, evidenceRef]);
        return id;
      });
      if (!result) throw new VerificationError("RATE_LIMITED");
      return { requestId: result, status: "Pending" as const };
    },
    async reviewManual(authorization: string | null, requestId: string) {
      if (!uuid(requestId)) throw new VerificationError("INVALID_INPUT");
      return verificationTransaction(pool, async (db) => {
        await requireSuperadmin(db, authorization);
        const result = await db.query("SELECT * FROM manual_verification_requests WHERE id=$1", [requestId]);
        if (!result.rows[0]) throw new VerificationError("INVALID_INPUT");
        return result.rows[0] as { id: string; process_id: string; reason: string; evidence_ref: string; status: string };
      });
    },
    async decideManual(authorization:string|null,input:ManualDecision){
      return verificationTransaction(pool,async db=>{
        const actor=await requireSuperadmin(db,authorization);
        return decideManualRecord(db,actor,input,()=>{authenticateMember(authorization,{secret:adminAuth.secret,issuer:adminAuth.issuer,audience:"hepipro-superadmin-verification"});});
      });
    },
    // Internal bridge uses the real session service, without minting a legacy JWT.
    async decideManualWithSession(auth:Pick<ReturnType<typeof createLoginService>,'withSession'>,cookie:string|null,input:ManualDecision){
      if(!input||!uuid(input.requestId)||!["Approved","Rejected"].includes(input.decision))throw new VerificationError("INVALID_INPUT");
      text(input.reason);text(input.evidenceRef);
      if(purpose!=="registration")throw new VerificationError("INVALID_PROOF");
      return auth.withSession(cookie,async(db,actor)=>{
        if(actor.role!=="Superadmin"||!actor.freshMfa)throw new LoginError("FORBIDDEN");
        const request=await db.query(`SELECT r.id FROM manual_verification_requests r JOIN verification_processes p ON p.id=r.process_id
          WHERE r.id=$1 AND coalesce(to_jsonb(p)->>'purpose','registration')='registration'`,[input.requestId]);
        if(!request.rowCount)throw new VerificationError("INVALID_PROOF");
        return decideManualRecord(db,actor.memberId,input,()=>{});
      });
    },
  };
}

// Called in the registration transaction, after locking the process. No browser flags.
export async function assertCandidateVerification(db: PoolClient, credential: ProcessCredential,
  subjectRef: string, replayRegistrationId?: string): Promise<string | null> {
  const row = await lockVerificationProcess(db, credential, subjectRef, replayRegistrationId !== undefined);
  if ((row.purpose ?? "registration") !== "registration") throw new VerificationError("INVALID_PROOF");
  if (replayRegistrationId) {
    const existing = await db.query("SELECT 1 FROM registration_verifications WHERE process_id=$1 AND registration_id=$2",
      [row.id, replayRegistrationId]);
    if (!existing.rows[0]) throw new VerificationError("INVALID_PROOF");
    return null;
  }
  const proof = await db.query(`SELECT id FROM candidate_verification_proofs WHERE process_id=$1
    AND expires_at>clock_timestamp() ORDER BY verified_at DESC LIMIT 1 FOR SHARE`, [row.id]);
  if (!proof.rows[0]) throw new VerificationError("INVALID_PROOF");
  return proof.rows[0].id as string;
}
export async function consumeCandidateVerification(db: PoolClient, credential: ProcessCredential,
  proofId: string, registrationId: string): Promise<void> {
  await db.query("INSERT INTO registration_verifications(process_id,registration_id,proof_id) VALUES($1,$2,$3)",
    [credential.processId, registrationId, proofId]);
  await audit(db, credential.processId, "CONSUMED");
}
