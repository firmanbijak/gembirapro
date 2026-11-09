import { createHash } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { seal, unseal } from '../payments/private-data.ts';
import { createVerificationService, lockVerificationProcess, VerificationError, type ProcessCredential } from '../verification/service.ts';
import { readPublishedRegistrationDocument } from '../registration/configuration.ts';
import { recordConsent } from '../registration/consent.ts';
import { CrmError, email, shape, text } from './primitives.ts';

type Context = {
  credential: ProcessCredential & { subjectRef: string }; challengeId: string;
  ref: string; name: string; email: string; expires: number;
  documentId: string; privacyVersion: string; privacyHash: string;
};
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
function referral(value: unknown): string {
  if (typeof value !== 'string' || !/^HP[0-9]{3,19}$/i.test(value)) throw new CrmError('INVALID_INPUT');
  return value.toUpperCase();
}
async function owner(db: Pick<PoolClient, 'query'>, code: string) {
  const member = (await db.query<{ id: string }>("SELECT id FROM members WHERE member_code=$1 AND status='Aktif' FOR SHARE", [code])).rows[0];
  if (!member) throw new CrmError('NOT_FOUND');
  return member.id;
}
export function createReferralCapture(options: {
  pool: Pool; secret: string; contextSeconds: number; verification: () => ReturnType<typeof createVerificationService>;
}) {
  const { pool, secret, contextSeconds } = options;
  if (Buffer.byteLength(secret) < 32 || !Number.isSafeInteger(contextSeconds) || contextSeconds < 1 || contextSeconds > 3600) throw new CrmError('UNAVAILABLE');
  async function privacy(db: Pick<Pool, 'query'> = pool) {
    const doc = await readPublishedRegistrationDocument(db);
    return doc?.privacy_body.trim() && doc.privacy_version.trim() ? doc : null;
  }
  function decode(token: string): Context {
    try {
      if (!token || token.length > 5000) throw new Error();
      const value: Context = JSON.parse(unseal(secret, 'crm-capture', 'v1', Buffer.from(token, 'base64url')).toString());
      if (value.expires <= Date.now()) throw new Error();
      return value;
    } catch { throw new CrmError('CONFLICT'); }
  }
  return {
    async info(code: string) {
      const ref = referral(code); await owner(pool, ref);
      const doc = await privacy();
      return { ref, ready: !!doc, privacyVersion: doc?.privacy_version ?? null };
    },
    async start(value: Record<string, unknown>) {
      shape(value, ['ref', 'name', 'email', 'requestContact', 'privacyVersion']);
      if (value.requestContact !== true) throw new CrmError('INVALID_INPUT');
      const ref = referral(value.ref), name = text(value.name, 200), contact = email(value.email);
      await owner(pool, ref);
      const doc = await privacy();
      if (!doc) throw new CrmError('UNAVAILABLE');
      if (value.privacyVersion !== doc.privacy_version) throw new CrmError('CONFLICT');
      const verification = options.verification();
      // Reuse existing durable contact/global rate limits. Never trust forwarded IP headers.
      const credential = await verification.createProcess({ email: contact, ip: '0.0.0.0' });
      const sent = await verification.sendOtp(credential, { channel: 'email', destination: contact, ip: '0.0.0.0' });
      const context: Context = { credential, challengeId: sent.challengeId, ref, name, email: contact,
        expires: Date.now() + contextSeconds * 1000, documentId: doc.id, privacyVersion: doc.privacy_version, privacyHash: digest(doc.privacy_body) };
      return seal(secret, 'crm-capture', 'v1', Buffer.from(JSON.stringify(context))).toString('base64url');
    },
    async verify(token: string, code: unknown) {
      if (typeof code !== 'string' || !/^\d{6,10}$/.test(code)) throw new CrmError('INVALID_INPUT');
      const context = decode(token);
      // A retry may read its own receipt only after the process credential is authenticated.
      const db = await pool.connect();
      try {
        await db.query('BEGIN');
        const process = await lockVerificationProcess(db, context.credential);
        if (process.purpose !== 'crm_capture') throw new CrmError('INVALID_INPUT');
        const receipt = await db.query('SELECT 1 FROM crm_capture_receipts WHERE process_id=$1', [context.credential.processId]);
        await db.query('COMMIT');
        if (receipt.rowCount) return { status: 'Captured', replayed: true };
      } catch (error) { await db.query('ROLLBACK'); throw error; } finally { db.release(); }
      try { await options.verification().verifyOtp(context.credential, { challengeId: context.challengeId, code, ip: '0.0.0.0' }, async (client, proofId) => {
        const doc = await privacy(client);
        if (!doc || doc.id !== context.documentId || doc.privacy_version !== context.privacyVersion || digest(doc.privacy_body) !== context.privacyHash) throw new CrmError('CONFLICT');
        const ownerId = await owner(client, context.ref);
        const process = (await client.query<{ email_hash: Buffer }>('SELECT email_hash FROM verification_processes WHERE id=$1 AND purpose=\'crm_capture\'', [context.credential.processId])).rows[0];
        if (!process) throw new CrmError('INVALID_INPUT');
        const inserted = (await client.query<{ id: string }>(`INSERT INTO crm_leads(owner_member_id,source,name,email,email_hash)
          VALUES($1,'REFERRAL',$2,$3,$4) ON CONFLICT(owner_member_id,email_hash) DO NOTHING RETURNING id`, [ownerId, context.name, context.email, process.email_hash])).rows[0];
        const lead = inserted ?? (await client.query<{ id: string }>('SELECT id FROM crm_leads WHERE owner_member_id=$1 AND email_hash=$2', [ownerId, process.email_hash])).rows[0];
        const consent = await recordConsent(pool, { verifiedSubjectRef: context.credential.subjectRef, consentVersion: context.privacyVersion, accepted: true }, client);
        await client.query(`INSERT INTO crm_capture_receipts(process_id,proof_id,lead_id,privacy_document_id,privacy_version,privacy_sha256,consent_record_id)
          VALUES($1,$2,$3,$4,$5,$6,$7)`, [context.credential.processId, proofId, lead.id, context.documentId, context.privacyVersion, context.privacyHash, consent.consentRecordId]);
      }); } catch (error) {
        // Concurrent retry after OTP consumption can only read the same authenticated receipt.
        if (error instanceof VerificationError && error.code === 'INVALID_CODE') {
          const receipt = await pool.query('SELECT 1 FROM crm_capture_receipts WHERE process_id=$1', [context.credential.processId]);
          if (receipt.rowCount) return { status: 'Captured', replayed: true };
        }
        throw error;
      }
      return { status: 'Captured', replayed: false };
    },
  };
}
