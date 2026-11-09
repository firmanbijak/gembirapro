import { createHash, randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";

export type ConsentReference = {
  consentRecordId: string;
  requiredConsentVersion: string;
};

export class ConsentError extends Error {
  readonly code: "INVALID_CONSENT_INPUT" | "CONSENT_UNAVAILABLE";

  constructor(code: ConsentError["code"]) {
    super(code);
    this.code = code;
  }
}

export function consentSubjectHash(verifiedSubjectRef: string): string {
  if (typeof verifiedSubjectRef !== "string" || !verifiedSubjectRef.trim()
      || Buffer.byteLength(verifiedSubjectRef, "utf8") > 512) {
    throw new ConsentError("INVALID_CONSENT_INPUT");
  }
  return createHash("sha256").update(verifiedSubjectRef, "utf8").digest("hex");
}

function validateVersion(version: string): void {
  if (typeof version !== "string" || !version || version.trim() !== version
      || Buffer.byteLength(version, "utf8") > 100) {
    throw new ConsentError("INVALID_CONSENT_INPUT");
  }
}

export function validateConsentReference(reference: ConsentReference): void {
  if (typeof reference.consentRecordId !== "string"
      || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
        .test(reference.consentRecordId)) {
    throw new ConsentError("INVALID_CONSENT_INPUT");
  }
  validateVersion(reference.requiredConsentVersion);
}

// Internal server entry point, not an HTTP handler. The caller must obtain the
// subject from verified authentication and the version from server policy.
// accepted records an explicit action; it does not verify identity by itself.
export async function recordConsent(
  pool: Pool,
  input: { verifiedSubjectRef: string; consentVersion: string; accepted: boolean },
  transaction?: PoolClient,
  recordId?: string,
): Promise<{ consentRecordId: string; acceptedAt: Date }> {
  const subjectHash = consentSubjectHash(input.verifiedSubjectRef);
  validateVersion(input.consentVersion);
  if (input.accepted !== true) throw new ConsentError("INVALID_CONSENT_INPUT");
  const id = recordId ?? randomUUID();
  validateConsentReference({ consentRecordId: id, requiredConsentVersion: input.consentVersion });
  const db = transaction ?? pool;
  await db.query(
    `INSERT INTO consent_records (id, subject_hash, consent_version)
     VALUES ($1, decode($2, 'hex'), $3) ON CONFLICT (id) DO NOTHING`,
    [id, subjectHash, input.consentVersion],
  );
  const result = await db.query<{ accepted_at: Date }>(
    "SELECT accepted_at FROM consent_records WHERE id=$1 AND subject_hash=decode($2,'hex') AND consent_version=$3",
    [id, subjectHash, input.consentVersion]);
  if (!result.rows[0]) throw new ConsentError("CONSENT_UNAVAILABLE");
  return { consentRecordId: id, acceptedAt: result.rows[0].accepted_at };
}

export async function assertRegistrationConsent(
  client: PoolClient,
  input: ConsentReference & { verifiedSubjectRef: string },
): Promise<void> {
  validateConsentReference(input);
  const subjectHash = consentSubjectHash(input.verifiedSubjectRef);
  const result = await client.query(
    `SELECT id FROM consent_records
     WHERE id = $1 AND subject_hash = decode($2, 'hex') AND consent_version = $3
     FOR SHARE`,
    [input.consentRecordId, subjectHash, input.requiredConsentVersion],
  );
  if (!result.rows[0]) throw new ConsentError("CONSENT_UNAVAILABLE");
}
