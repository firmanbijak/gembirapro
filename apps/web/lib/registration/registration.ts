import { lockActiveMember } from '../member-api/status.ts';
import { createHash } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { assertRegistrationConsent, validateConsentReference } from "./consent.ts";
import type { ConsentReference } from "./consent.ts";
import { authorizedVoucherOwner, directVoucherUse } from "./voucher-authorization.ts";
import { assertRegistrationSubmission } from './submission.ts';
import type { VoucherUseAuthorization } from "./voucher-authorization.ts";
import { ensureRegistrationShipment, validateShippingRecipient } from "./shipping.ts";
import type { ShippingRecipient } from "./shipping.ts";
import { assertCandidateVerification, consumeCandidateVerification, validateCredential,
  type ProcessCredential } from "../verification/service.ts";

export type RegistrationInput = {
  sponsorCode: string;
  packageCode: string;
  voucherCode: string;
  idempotencyKey: string;
};

export type TrustedRegistrationInput = RegistrationInput & ConsentReference & {
  // Legacy name: this is a server-issued subject reference, not an identity
  // claim. Direct submission explicitly leaves contact unverified.
  verifiedSubjectRef: string;
  voucherAuthorization: VoucherUseAuthorization;
  recipient: ShippingRecipient;
  verification: ProcessCredential;
  directSubmission?:boolean;
};

export type RegistrationResult = {
  memberCode: string;
  registrationId: string;
  replayed: boolean;
};

export class RegistrationError extends Error {
  readonly code: "INVALID_INPUT" | "SPONSOR_UNAVAILABLE" |
    "PACKAGE_UNAVAILABLE" | "VOUCHER_UNAVAILABLE" | "IDEMPOTENCY_CONFLICT";

  constructor(code: RegistrationError["code"]) {
    super(code);
    this.code = code;
  }
}

function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export function validateRegistrationInput(input: RegistrationInput): RegistrationInput {
  if (!/^HP[0-9]{3,19}$/.test(input.sponsorCode)
      || !input.packageCode || input.packageCode.trim() !== input.packageCode
      || Buffer.byteLength(input.packageCode, "utf8") > 100
      || !input.voucherCode || Buffer.byteLength(input.voucherCode, "utf8") > 512
      || !/^[A-Za-z0-9._:-]{8,128}$/.test(input.idempotencyKey)) {
    throw new RegistrationError("INVALID_INPUT");
  }
  return input;
}

type ExistingRow = { request_hash_hex: string; registration_id: string; member_code: string };
type IdRow = { id: string };
type MemberRow = { id: string; member_code: string };
type SponsorRow = { id: string; status: string };
type VoucherRow = { id: string; payment_confirmed_at: Date | null; blocked_at: Date | null };

async function runRegistration(
  client: PoolClient, input: TrustedRegistrationInput, voucherOwnerMemberId: string,
): Promise<RegistrationResult> {
  // A legacy capability or previously issued grant never overrides current status.
  if(!await lockActiveMember(client,voucherOwnerMemberId))throw new RegistrationError("VOUCHER_UNAVAILABLE");

  const keyHash = sha256Hex(input.idempotencyKey);
  const voucherHash = sha256Hex(input.voucherCode);
  const requestHash = sha256Hex(JSON.stringify({
    sponsorCode: input.sponsorCode,
    packageCode: input.packageCode,
    voucherHash,
    subjectHash: sha256Hex(input.verifiedSubjectRef),
    consentRecordId: input.consentRecordId,
    requiredConsentVersion: input.requiredConsentVersion,
    voucherOwnerMemberId,
    verificationProcessId: input.verification.processId,
    recipientHash: sha256Hex(JSON.stringify(input.recipient)),
    ...(input.directSubmission?{directSubmission:true}:{}),
  }));

  // A matching retry waits for the first transaction, then reads its result.
  // Hash collisions only serialize unrelated requests; the full hash is the PK.
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [keyHash]);
  const existing = await client.query<ExistingRow>(
    `SELECT encode(rr.request_hash, 'hex') AS request_hash_hex,
            rr.registration_id, m.member_code
       FROM registration_requests AS rr
       JOIN registrations AS r ON r.id = rr.registration_id
       JOIN members AS m ON m.id = r.member_id
      WHERE rr.key_hash = decode($1, 'hex')`,
    [keyHash],
  );
  if (existing.rows[0]) {
    if (existing.rows[0].request_hash_hex !== requestHash) {
      throw new RegistrationError("IDEMPOTENCY_CONFLICT");
    }
    if(input.directSubmission)await assertRegistrationSubmission(client,input.verification,input.verifiedSubjectRef,existing.rows[0].registration_id);
    else await assertCandidateVerification(client,input.verification,input.verifiedSubjectRef,existing.rows[0].registration_id);
    return {
      memberCode: existing.rows[0].member_code,
      registrationId: existing.rows[0].registration_id,
      replayed: true,
    };
  }

  // Check evidence inside the same transaction, before creating any member.
  await assertRegistrationConsent(client, input);

  const sponsor = await client.query<SponsorRow>(
    "SELECT id, status FROM members WHERE member_code = $1 FOR SHARE",
    [input.sponsorCode],
  );
  if (sponsor.rows[0]?.status !== "Aktif") {
    throw new RegistrationError("SPONSOR_UNAVAILABLE");
  }
  const registrationPackage = await client.query<IdRow>(
    "SELECT id FROM packages WHERE code = $1 AND kind = 'REGISTRATION' AND is_active FOR SHARE",
    [input.packageCode],
  );
  if (!registrationPackage.rows[0]) {
    throw new RegistrationError("PACKAGE_UNAVAILABLE");
  }
  const voucher = await client.query<VoucherRow>(
    `SELECT id, payment_confirmed_at, blocked_at
       FROM vouchers WHERE code_hash = decode($1, 'hex') FOR UPDATE`,
    [voucherHash],
  );
  if (!voucher.rows[0]?.payment_confirmed_at || voucher.rows[0].blocked_at) {
    throw new RegistrationError("VOUCHER_UNAVAILABLE");
  }
  const redeemed = await client.query<IdRow>(
    "SELECT voucher_id AS id FROM voucher_redemptions WHERE voucher_id = $1",
    [voucher.rows[0].id],
  );
  if (redeemed.rows[0]) throw new RegistrationError("VOUCHER_UNAVAILABLE");
  if ((await client.query('SELECT 1 FROM ro_pin_redemptions WHERE voucher_id=$1',[voucher.rows[0].id])).rowCount)
    throw new RegistrationError('VOUCHER_UNAVAILABLE');

  // Keep P03-E1's voucher/ownership lock order. Legacy owner capabilities must
  // match; direct capabilities bind the verified company-issued secret to this
  // current owner for audit. Neither path derives the sponsor from ownership.
  const ownership = await client.query<{ owner_member_id: string }>(
    "SELECT owner_member_id FROM voucher_ownerships WHERE voucher_id = $1 FOR UPDATE",
    [voucher.rows[0].id],
  );
  if (ownership.rows[0]?.owner_member_id !== voucherOwnerMemberId) {
    throw new RegistrationError("VOUCHER_UNAVAILABLE");
  }

  // Lock the server-stored contact proof OR the approved direct submission
  // intent. The latter never creates a contact proof or marks Email verified.
  const proofId=input.directSubmission?(await assertRegistrationSubmission(client,input.verification,input.verifiedSubjectRef),null):
    await assertCandidateVerification(client,input.verification,input.verifiedSubjectRef);

  // This order is only a record of the selected registration package. Its
  // 'created' status does not prove package payment or trigger commission.
  const member = await client.query<MemberRow>(
    "INSERT INTO members (sponsor_id, status) VALUES ($1, 'Aktif') RETURNING id, member_code",
    [sponsor.rows[0].id],
  );
  const order = await client.query<IdRow>(
    `INSERT INTO orders (member_id, package_id, kind, status)
     VALUES ($1, $2, 'REGISTRATION', 'created') RETURNING id`,
    [member.rows[0].id, registrationPackage.rows[0].id],
  );
  const registration = await client.query<IdRow>(
    `INSERT INTO registrations (member_id, order_id, voucher_id)
     VALUES ($1, $2, $3) RETURNING id`,
    [member.rows[0].id, order.rows[0].id, voucher.rows[0].id],
  );
  await client.query(
    directVoucherUse(input.voucherAuthorization)?
    `INSERT INTO voucher_redemptions (voucher_id, registration_id, redeemed_by_member_id, owner_member_id,redeem_authority,requested_by_member_id,sponsor_member_id)
     VALUES ($1,$2,$3,$4,'SECRET_CODE',$5,$6)`:
    `INSERT INTO voucher_redemptions (voucher_id, registration_id, redeemed_by_member_id, owner_member_id) VALUES ($1,$2,$3,$4)`,
    [voucher.rows[0].id, registration.rows[0].id, member.rows[0].id, voucherOwnerMemberId,
      ...(directVoucherUse(input.voucherAuthorization)?[directVoucherUse(input.voucherAuthorization)!.actorId,sponsor.rows[0].id]:[])],
  );
  await ensureRegistrationShipment(client, {
    orderId: order.rows[0].id, voucherId: voucher.rows[0].id,
    recipient: input.recipient, authorizedOwnerMemberId: voucherOwnerMemberId,
  });
  await client.query(
    `INSERT INTO registration_consents (registration_id, consent_record_id)
     VALUES ($1, $2)`,
    [registration.rows[0].id, input.consentRecordId],
  );
  await client.query(
    `INSERT INTO registration_requests (key_hash, request_hash, registration_id)
     VALUES (decode($1, 'hex'), decode($2, 'hex'), $3)`,
    [keyHash, requestHash, registration.rows[0].id],
  );
  if(input.directSubmission){
    await client.query("INSERT INTO registration_verifications(process_id,registration_id,source) VALUES($1,$2,'DIRECT_SUBMISSION')",[input.verification.processId,registration.rows[0].id]);
  }else await consumeCandidateVerification(client,input.verification,proofId!,registration.rows[0].id);
  return {
    memberCode: member.rows[0].member_code,
    registrationId: registration.rows[0].id,
    replayed: false,
  };
}

export async function registerWithVoucher(pool: Pool, rawInput: TrustedRegistrationInput, transaction?: PoolClient): Promise<RegistrationResult> {
  validateRegistrationInput(rawInput);
  validateConsentReference(rawInput);
  if (typeof rawInput.verifiedSubjectRef !== "string" || !rawInput.verifiedSubjectRef
      || Buffer.byteLength(rawInput.verifiedSubjectRef, "utf8") > 512) {
    throw new RegistrationError("INVALID_INPUT");
  }
  // Copy before awaiting anything: later caller mutations cannot alter the
  // snapshot or make its stored values differ from the idempotency fingerprint.
  const input = { ...rawInput, recipient: validateShippingRecipient(rawInput.recipient),
    verification: rawInput.verification && Object.freeze({ ...rawInput.verification }) };
  // Invalid/missing/fabricated capabilities fail before opening a DB connection.
  const voucherOwnerMemberId = authorizedVoucherOwner(input.voucherAuthorization,input.voucherCode);
  if(input.directSubmission&&!directVoucherUse(input.voucherAuthorization))throw new RegistrationError('INVALID_INPUT');
  validateCredential(input.verification);
  if (transaction) return runRegistration(transaction, input, voucherOwnerMemberId);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await runRegistration(client, input, voucherOwnerMemberId);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
