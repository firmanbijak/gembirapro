import { timingSafeEqual } from 'node:crypto';
import type { PoolClient } from 'pg';
import { lockActiveMember } from '../member-api/status.ts';
import { lockVerificationProcess,normalizeContact,verificationContactHash,type ProcessCredential } from '../verification/service.ts';
import { LoginError } from './primitives.ts';
// The caller already owns the registration transaction. Never trust a frontend verified flag.
export async function verifiedRegistrationAccount(db:PoolClient,registrationId:string,credential:ProcessCredential,email:string,fingerprintSecret:string){
 const contact=normalizeContact('email',email),process=await lockVerificationProcess(db,credential,undefined,true);
 if(process.purpose!=='registration'||!timingSafeEqual(process.email_hash,verificationContactHash(fingerprintSecret,'email',contact)))throw new LoginError('FORBIDDEN');
 const row=(await db.query<{member_id:string;proof_id:string}>(`SELECT r.member_id,rv.proof_id FROM registrations r
 JOIN registration_verifications rv ON rv.registration_id=r.id JOIN candidate_verification_proofs p ON p.id=rv.proof_id
 LEFT JOIN manual_verification_requests m ON m.id=p.manual_request_id
 WHERE r.id=$1 AND rv.process_id=$2 AND (p.method='EMAIL_OTP' OR(p.method='MANUAL' AND m.channel='email' AND m.status='Approved'))`,[registrationId,process.id])).rows[0];
 if(!row||!await lockActiveMember(db,row.member_id))throw new LoginError('FORBIDDEN');
 return {...row,email:contact};
}
