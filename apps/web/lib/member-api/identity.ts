import type { Pool } from 'pg';
import type { createLoginService } from '../auth/service.ts';
import { LoginError } from '../auth/primitives.ts';
import { lockActiveMember } from './status.ts';
import { privateHash,seal } from '../payments/private-data.ts';

export class IdentityConflict extends Error {}
type Auth=Pick<ReturnType<typeof createLoginService>,'withSession'>;
export function createMemberIdentity(pool:Pool,auth:Auth,secret:string){
 if(Buffer.byteLength(secret)<32)throw new LoginError('UNAVAILABLE');
 void pool; // Session owns the transaction and connection, matching the existing core.
 return {
  async read(cookie:string|null){
   return auth.withSession(cookie,async(db,actor)=>{
    if(!await lockActiveMember(db,actor.memberId))throw new LoginError('FORBIDDEN');
    const r=(await db.query<{nik_last4:string;recorded_at:Date}>('SELECT nik_last4,recorded_at FROM member_identity_records WHERE member_id=$1',[actor.memberId])).rows[0];
    return {recorded:!!r,maskedNik:r?'•••• •••• •••• '+r.nik_last4:null,recordedAt:r?.recorded_at.toISOString()??null,identityVerified:false};
   });
  },
  async save(cookie:string|null,nik:unknown){
   if(typeof nik!=='string'||!/^\d{16}$/.test(nik))throw new LoginError('INVALID_INPUT');
   const hash=privateHash(secret,'member-nik-uniqueness-v1',nik);
   return auth.withSession(cookie,async(db,actor)=>{
    if(!await lockActiveMember(db,actor.memberId))throw new LoginError('FORBIDDEN');
    const existing=(await db.query<{matches:boolean}>('SELECT nik_hash=$2 AS matches FROM member_identity_records WHERE member_id=$1',[actor.memberId,hash])).rows[0];
    if(existing){if(!existing.matches)throw new IdentityConflict();return {recorded:true};}
    const ciphertext=seal(secret,'member-nik-storage-v1',actor.memberId,Buffer.from(nik));
    const inserted=await db.query('INSERT INTO member_identity_records(member_id,nik_hash,nik_ciphertext,nik_last4) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING member_id',[actor.memberId,hash,ciphertext,nik.slice(-4)]);
    if(!inserted.rowCount){
     const retry=(await db.query<{matches:boolean}>('SELECT nik_hash=$2 AS matches FROM member_identity_records WHERE member_id=$1',[actor.memberId,hash])).rows[0];
     if(!retry?.matches)throw new IdentityConflict();
    }
    return {recorded:true};
   });
  },
 };
}
