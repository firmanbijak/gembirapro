import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { hashPassword, validPasswordInput } from './passwords.ts';
import { lockActiveMember } from '../member-api/status.ts';
import { verifiedRegistrationAccount } from './registration-account.ts';
import { normalizeContact, verificationContactHash, verificationTransaction, type ProcessCredential } from '../verification/service.ts';
import { seal, unseal } from '../payments/private-data.ts';
import type { NoticeAdapter } from '../payments/notifications.ts';

export class ActivationError extends Error {
  readonly code: 'INVALID_INPUT' | 'INVALID_LINK' | 'RATE_LIMITED' | 'UNAVAILABLE';
  constructor(code: ActivationError['code']) { super(code); this.code=code; }
}
type ActivationRow = { id: string; member_id: string; registration_id: string; process_id: string; credential_version: string;
 token_hash: Buffer; token_ciphertext: Buffer | null; expires_at: Date; consumed_at: Date | null;
 state: string; attempts: number; next_attempt_at: Date; last_requested_at: Date; lease_expires_at: Date | null; now: Date };
type Credential = { email: string; enabled: boolean; password_hash: string | null; role: string; credential_version: string; contact_verification_ref: string };
export type ActivationPolicy = { lifetimeSeconds: number; passwordMinLength: number; cooldownSeconds: number; windowSeconds: number; accountLimit: number; globalLimit: number };
const digest = (token: string) => createHash('sha256').update(token).digest();
export function activationTokenId(value: unknown): string {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.[A-Za-z0-9_-]{43}$/.test(value)) throw new ActivationError('INVALID_LINK');
  return value.split('.')[0];
}
const audit = (db: PoolClient, id: string, event: string) => db.query('INSERT INTO login_activation_audit(activation_id,event) VALUES($1,$2)', [id,event]);
export function createLoginActivationService(options: { pool: Pool; secret: string; fingerprintSecret: string; origin: string; policy: ActivationPolicy; email: NoticeAdapter }) {
  const { pool, secret, fingerprintSecret, email: adapter } = options, policy = Object.freeze({...options.policy});
  if (Buffer.byteLength(secret)<32 || Buffer.byteLength(fingerprintSecret)<32 || secret===fingerprintSecret) throw new ActivationError('UNAVAILABLE');
  const origin = new URL(options.origin);
  if (origin.protocol!=='https:' || origin.origin!==options.origin) throw new ActivationError('UNAVAILABLE');
  for (const value of Object.values(policy)) if (!Number.isSafeInteger(value) || value<1 || value>2147483646) throw new ActivationError('UNAVAILABLE');
  if (policy.lifetimeSeconds>3600 || policy.passwordMinLength>1024) throw new ActivationError('UNAVAILABLE');
  function token(id: string) { return id+'.'+randomBytes(32).toString('base64url'); }
  function encrypted(id: string, value: string) { return seal(secret,'member-login-activation',id,Buffer.from(value)); }
  async function rate(operation: string, subject: string) {
    const allowed = await verificationTransaction(pool, async db => {
      let ok = true;
      for (const [scope, limit] of [['global',policy.globalLimit], [subject,policy.accountLimit]] as const) {
        const key=createHmac('sha256',secret).update(JSON.stringify(['activation-rate',operation,scope])).digest();
        const result=await db.query<{hits:number}>(`INSERT INTO auth_rate_limits(key_hash,hits) VALUES($1,1)
          ON CONFLICT(key_hash) DO UPDATE SET hits=CASE WHEN auth_rate_limits.window_start<=clock_timestamp()-make_interval(secs=>$2)
          THEN 1 ELSE least(auth_rate_limits.hits+1,$3+1) END,
          window_start=CASE WHEN auth_rate_limits.window_start<=clock_timestamp()-make_interval(secs=>$2) THEN clock_timestamp() ELSE auth_rate_limits.window_start END
          RETURNING hits`,[key,policy.windowSeconds,limit]);
        if(result.rows[0].hits>limit)ok=false;
      }
      return ok;
    });
    if(!allowed)throw new ActivationError('RATE_LIMITED');
  }
  // Same lock order for activation, resend and delivery: member -> credential -> activation.
  async function pending(db: PoolClient, id: string, writeCredential=false) {
    const found=(await db.query<{member_id:string}>('SELECT member_id FROM login_activations WHERE id=$1',[id])).rows[0];
    if(!found || !await lockActiveMember(db,found.member_id))return null;
    const c=(await db.query<Credential>('SELECT * FROM login_credentials WHERE member_id=$1 FOR '+(writeCredential?'UPDATE':'SHARE'),[found.member_id])).rows[0];
    const a=(await db.query<ActivationRow>('SELECT *,clock_timestamp() AS now FROM login_activations WHERE id=$1 FOR UPDATE',[id])).rows[0];
    if(!a || !c || a.consumed_at || c.password_hash!==null || c.enabled || c.role!=='Member' || c.credential_version!==a.credential_version)return null;
    if((await db.query('SELECT 1 FROM verification_superadmins WHERE member_id=$1 AND enabled',[a.member_id])).rowCount)return null;
    const p=(await db.query<{email_hash:Buffer}>(`SELECT p.email_hash FROM verification_processes p
      JOIN registration_verifications rv ON rv.process_id=p.id JOIN registrations r ON r.id=rv.registration_id
      WHERE p.id=$1 AND p.purpose='registration' AND r.id=$2 AND r.member_id=$3`,[a.process_id,a.registration_id,a.member_id])).rows[0];
    if(!p || !timingSafeEqual(p.email_hash,verificationContactHash(fingerprintSecret,'email',c.email)))return null;
    return {a,c};
  }
  async function claim(id: string) {
    return verificationTransaction(pool,async db=>{
      const row=await pending(db,id);if(!row)return null;const {a,c}=row;
      if(!((a.state==='PENDING'&&a.next_attempt_at<=a.now)||(a.state==='SENDING'&&a.lease_expires_at!<=a.now)))return null;
      if(a.expires_at<=a.now){
        const renewed=token(a.id), cipher=encrypted(a.id,renewed);
        await db.query('UPDATE login_activations SET token_hash=$2,token_ciphertext=$3,expires_at=clock_timestamp()+make_interval(secs=>$4) WHERE id=$1',[a.id,digest(renewed),cipher,policy.lifetimeSeconds]);
        a.token_ciphertext=cipher;await audit(db,a.id,'REISSUED');
      }
      const lease=randomUUID();
      await db.query(`UPDATE login_activations SET state='SENDING',attempts=attempts+1,lease_token=$2,lease_expires_at=clock_timestamp()+interval '60 seconds' WHERE id=$1`,[a.id,lease]);
      return {id:a.id,email:c.email,ciphertext:a.token_ciphertext!,lease,attempts:a.attempts+1};
    });
  }
  async function deliver(id: string): Promise<boolean> {
    const message=await claim(id);if(!message)return false;
    try{
      // Token belongs to the verified candidate, never the sponsor or caller.
      const value=unseal(secret,'member-login-activation',message.id,message.ciphertext).toString();
      const signal=AbortSignal.timeout(15000);
      const sending=adapter.send({destination:message.email,subject:'Buat kata sandi akun HepiPro Anda',
        text:'Pendaftaran HepiPro Anda berhasil. Buat sendiri kata sandi melalui tautan sekali pakai berikut. Jangan bagikan tautan ini.\n'+options.origin+'/activate-account#token='+value,
        messageId:message.id,signal});
      await Promise.race([sending,new Promise<never>((_,reject)=>signal.addEventListener('abort',()=>reject(new ActivationError('UNAVAILABLE')),{once:true}))]);
      return verificationTransaction(pool,async db=>{
        const row=await pending(db,message.id);if(!row)return false;
        const changed=await db.query(`UPDATE login_activations SET state='SENT',sent_at=clock_timestamp(),lease_token=NULL,lease_expires_at=NULL,last_error_code=NULL
          WHERE id=$1 AND lease_token=$2 AND state='SENDING' RETURNING id`,[message.id,message.lease]);
        if(changed.rowCount)await audit(db,message.id,'SENT');return !!changed.rowCount;
      });
    }catch{
      await verificationTransaction(pool,async db=>{
        const row=await pending(db,message.id);if(!row)return;
        const changed=await db.query(`UPDATE login_activations SET state='PENDING',lease_token=NULL,lease_expires_at=NULL,last_error_code='DELIVERY_UNAVAILABLE',
          next_attempt_at=clock_timestamp()+make_interval(secs=>$3) WHERE id=$1 AND lease_token=$2 AND state='SENDING' RETURNING id`,[message.id,message.lease,Math.min(3600,60*2**Math.min(message.attempts-1,6))]);
        if(changed.rowCount)await audit(db,message.id,'RETRY');
      });
      return false;
    }
  }
  return {
    async prepare(db: PoolClient, registrationId: string, credential: ProcessCredential, candidateEmail: string) {
      const row=await verifiedRegistrationAccount(db,registrationId,credential,candidateEmail,fingerprintSecret);
      const contact=row.email;
      const prior=(await db.query<{id:string}>('SELECT id FROM login_activations WHERE registration_id=$1',[registrationId])).rows[0];
      if(prior)return;
      // Unique email/member constraints reserve the account in this registration transaction.
      const c=(await db.query<{credential_version:string}>(`INSERT INTO login_credentials(member_id,email,password_hash,contact_verification_ref,enabled)
        VALUES($1,$2,NULL,$3,false) RETURNING credential_version`,[row.member_id,contact,'registration:'+registrationId+':proof:'+row.proof_id])).rows[0];
      const id=randomUUID(), value=token(id);
      await db.query(`INSERT INTO login_activations(id,member_id,registration_id,process_id,credential_version,token_hash,token_ciphertext,expires_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,clock_timestamp()+make_interval(secs=>$8))`,[id,row.member_id,registrationId,credential.processId,c.credential_version,digest(value),encrypted(id,value),policy.lifetimeSeconds]);
      await audit(db,id,'PREPARED');
    },
    async deliverRegistration(registrationId: string) {
      const row=(await pool.query<{id:string;state:string}>('SELECT id,state FROM login_activations WHERE registration_id=$1',[registrationId])).rows[0];
      return row ? ['SENT','COMPLETE'].includes(row.state)||deliver(row.id) : false;
    },
    async dispatch(limit=10) {
      if(!Number.isInteger(limit)||limit<1||limit>50)throw new ActivationError('INVALID_INPUT');
      const rows=(await pool.query<{id:string}>(`SELECT a.id FROM login_activations a
        JOIN login_credentials c ON c.member_id=a.member_id JOIN members m ON m.id=a.member_id
        WHERE ((a.state='PENDING' AND a.next_attempt_at<=clock_timestamp()) OR (a.state='SENDING' AND a.lease_expires_at<=clock_timestamp()))
        AND m.status='Aktif' AND NOT c.enabled AND c.password_hash IS NULL AND c.role='Member' AND c.credential_version=a.credential_version
        AND NOT EXISTS(SELECT 1 FROM verification_superadmins s WHERE s.member_id=a.member_id AND s.enabled)
        ORDER BY a.next_attempt_at,a.id LIMIT $1`,[limit])).rows;
      let sent=0;for(const row of rows)if(await deliver(row.id))sent++;return {sent};
    },
    async resend(candidateEmail: string) {
      const contact=normalizeContact('email',candidateEmail);await rate('resend',contact);
      const row=(await pool.query<{id:string}>(`SELECT a.id FROM login_activations a JOIN login_credentials c ON c.member_id=a.member_id WHERE c.email=$1`,[contact])).rows[0];
      if(row)await verificationTransaction(pool,async db=>{
        const current=await pending(db,row.id);if(!current)return;
        const {a}=current;
        if(a.state==='SENDING'||a.now.getTime()-a.last_requested_at.getTime()<policy.cooldownSeconds*1000)return;
        await db.query(`UPDATE login_activations SET state='PENDING',last_requested_at=clock_timestamp(),next_attempt_at=clock_timestamp(),lease_token=NULL,lease_expires_at=NULL WHERE id=$1`,[a.id]);
        await audit(db,a.id,'REQUESTED');
      });
    },
    async activate(value: unknown, password: unknown) {
      await rate('activate',typeof value==='string'?value.slice(0,36):'invalid');
      const id=activationTokenId(value);
      if(!validPasswordInput(password)||password.length<policy.passwordMinLength)throw new ActivationError('INVALID_INPUT');
      // Reject invalid/used/expired tokens before the memory-hard KDF.
      const inspect=async(db:PoolClient)=>{
        const row=await pending(db,id,true);
        if(!row||row.a.expires_at<=row.a.now||!timingSafeEqual(row.a.token_hash,digest(value as string)))throw new ActivationError('INVALID_LINK');
        return row;
      };
      await verificationTransaction(pool,inspect);
      const passwordHash=await hashPassword(password);
      await verificationTransaction(pool,async db=>{
        const {a}=await inspect(db);
        await db.query('UPDATE login_credentials SET password_hash=$2,enabled=true WHERE member_id=$1',[a.member_id,passwordHash]);
        await db.query(`UPDATE login_activations SET consumed_at=clock_timestamp(),state='COMPLETE',token_ciphertext=NULL,lease_token=NULL,lease_expires_at=NULL WHERE id=$1`,[a.id]);
        await audit(db,a.id,'ACTIVATED');
      });
    },
  };
}
