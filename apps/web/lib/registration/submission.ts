import type { PoolClient } from 'pg';
import { lockVerificationProcess, VerificationError, type ProcessCredential } from '../verification/service.ts';

// Validates a server-issued submission intent. This is NOT contact verification.
// Direct submissions never create an OTP or manual verification proof.
export async function assertRegistrationSubmission(db:PoolClient,credential:ProcessCredential,subject:string,registrationId?:string){
  const process=await lockVerificationProcess(db,credential,subject,registrationId!==undefined);
  if(process.purpose!=='registration')throw new VerificationError('INVALID_PROOF');
  if(!(await db.query('SELECT 1 FROM registration_submissions WHERE process_id=$1',[process.id])).rowCount)throw new VerificationError('INVALID_PROOF');
  if(registrationId&&!(await db.query("SELECT 1 FROM registration_verifications WHERE process_id=$1 AND registration_id=$2 AND source='DIRECT_SUBMISSION'",[process.id,registrationId])).rowCount)throw new VerificationError('INVALID_PROOF');
}
