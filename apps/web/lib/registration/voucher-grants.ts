import { requireSensitiveSession } from '../auth/sensitive-session.ts';
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Pool } from "pg";
import type { createLoginService } from "../auth/service.ts";
import { validId } from "../vouchers/purchase-primitives.ts";
import { normalizeContact } from "../verification/service.ts";
import { FlowError } from "./flow.ts";
import { voucherGrantEmailHash } from "./voucher-authorization.ts";

export function createVoucherGrantService(options:{pool:Pool;auth:Pick<ReturnType<typeof createLoginService>,'withSession'>;secret:string;lifetimeSeconds:number}){
  const {auth,secret,lifetimeSeconds}=options;
  if(secret.length<32||!Number.isInteger(lifetimeSeconds)||lifetimeSeconds<1||lifetimeSeconds>3600)throw new FlowError('UNAVAILABLE');
  return {
    async create(cookie:string|null,input:{voucherId:string;email:string}){
      if(!validId(input.voucherId))throw new FlowError('INVALID_INPUT');
      const email=normalizeContact('email',input.email);
      return auth.withSession(cookie,async(db,actor)=>{
        requireSensitiveSession(actor);
        const owner=(await db.query("SELECT member_code FROM members WHERE id=$1 AND status='Aktif' FOR SHARE",[actor.memberId])).rows[0];
        await db.query('SELECT id FROM vouchers WHERE id=$1 FOR UPDATE',[input.voucherId]);
        const voucher=(await db.query(`SELECT w.voucher_id,w.last_transfer_batch_id FROM voucher_ownerships w JOIN vouchers v ON v.id=w.voucher_id
          WHERE w.voucher_id=$1 AND w.owner_member_id=$2 AND v.payment_confirmed_at IS NOT NULL AND v.blocked_at IS NULL
          AND EXISTS(SELECT 1 FROM voucher_purchase_issuances i WHERE i.voucher_id=v.id)
          AND NOT EXISTS(SELECT 1 FROM voucher_redemptions r WHERE r.voucher_id=v.id)
          AND NOT EXISTS(SELECT 1 FROM ro_pin_redemptions r WHERE r.voucher_id=v.id) FOR UPDATE OF w`,[input.voucherId,actor.memberId])).rows[0];
        if(!owner||!voucher)throw new FlowError('FORBIDDEN');
        const old=(await db.query(`UPDATE registration_voucher_grants SET revoked_at=clock_timestamp()
          WHERE voucher_id=$1 AND revoked_at IS NULL AND consumed_registration_id IS NULL RETURNING id`,[input.voucherId])).rows;
        for(const grant of old)await db.query("INSERT INTO registration_voucher_grant_audit(grant_id,event,actor_ref) VALUES($1,'REVOKED',$2)",[grant.id,`member:${actor.memberId}`]);
        const id=randomUUID();const authorization=`${id}.${randomBytes(32).toString('base64url')}`;
        const row=(await db.query(`INSERT INTO registration_voucher_grants(id,voucher_id,owner_member_id,token_hash,recipient_email_hash,expires_at,ownership_transfer_id)
          VALUES($1,$2,$3,$4,$5,clock_timestamp()+make_interval(secs=>$6),$7) RETURNING expires_at`,
          [id,input.voucherId,actor.memberId,createHash('sha256').update(authorization).digest(),voucherGrantEmailHash(secret,email),lifetimeSeconds,voucher.last_transfer_batch_id])).rows[0];
        await db.query("INSERT INTO registration_voucher_grant_audit(grant_id,event,actor_ref) VALUES($1,'CREATED',$2)",[id,`member:${actor.memberId}`]);
        // The secret is returned once to its authenticated issuer. It must be
        // shared privately; fragment contents are never sent in HTTP URLs/logs.
        return {id,authorization,referral:owner.member_code,expiresAt:row.expires_at};
      });
    },
    async list(cookie:string|null){
      return auth.withSession(cookie,async(db,actor)=>(await db.query(`SELECT id,voucher_id,expires_at,
        CASE WHEN consumed_registration_id IS NOT NULL THEN 'Used' WHEN revoked_at IS NOT NULL THEN 'Revoked'
          WHEN expires_at<=clock_timestamp() THEN 'Expired' ELSE 'Available' END AS status
        FROM registration_voucher_grants WHERE owner_member_id=$1 ORDER BY created_at DESC LIMIT 100`,[actor.memberId])).rows);
    },
    async revoke(cookie:string|null,id:string){
      if(!/^[0-9a-f-]{36}$/.test(id))throw new FlowError('INVALID_INPUT');
      return auth.withSession(cookie,async(db,actor)=>{
        const grant=(await db.query('SELECT voucher_id FROM registration_voucher_grants WHERE id=$1 AND owner_member_id=$2',[id,actor.memberId])).rows[0];
        if(!grant)throw new FlowError('FORBIDDEN');
        await db.query('SELECT id FROM vouchers WHERE id=$1 FOR UPDATE',[grant.voucher_id]);
        const row=await db.query(`UPDATE registration_voucher_grants SET revoked_at=clock_timestamp()
          WHERE id=$1 AND revoked_at IS NULL AND consumed_registration_id IS NULL RETURNING id`,[id]);
        if(row.rowCount)await db.query("INSERT INTO registration_voucher_grant_audit(grant_id,event,actor_ref) VALUES($1,'REVOKED',$2)",[id,`member:${actor.memberId}`]);
        return {revoked:row.rowCount===1};
      });
    },
  };
}
