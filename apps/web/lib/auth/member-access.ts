import { createHmac,randomUUID,timingSafeEqual } from 'node:crypto';
import type { Pool,PoolClient } from 'pg';
import { createVerificationService,lockVerificationProcess,normalizeContact,verificationContactHash,verificationTransaction,VerificationError,validatePolicy,type OtpAdapter,type ProcessCredential,type VerificationPolicy } from '../verification/service.ts';
import { seal,unseal } from '../payments/private-data.ts';
import { lockActiveMember } from '../member-api/status.ts';
import { verifiedRegistrationAccount } from './registration-account.ts';
import type { LoginResult,createLoginService } from './service.ts';
import { hashPassword,validPasswordInput } from './passwords.ts';
import { LoginError } from './primitives.ts';
import { SmtpDeliveryError } from '../verification/smtp.ts';

type Auth=ReturnType<typeof createLoginService>;
type Account={member_id:string;email:string;enabled:boolean;role:string;credential_version:string;superadmin:boolean;contact_verification_ref:string};
type Access={id:string;member_id:string;purpose:'LOGIN'|'EMAIL_CHANGE';source:'EMAIL'|'SUPERADMIN';kind:string;generation:string;credential_version:string;
 contact_hash:Buffer;new_email:string|null;process_id:string|null;process_cipher:Buffer|null;challenge_id:string|null;state:string;
 lease_token:string|null;lease_expires_at:Date|null;requested_at:Date;next_attempt_at:Date;attempts:number;now:Date};
type Mail={destination:string;code:string;name:string;memberCode:string;kind:string;signal:AbortSignal;messageId:string};
export type MemberAccessOptions={pool:Pool;auth:Auth;secret:string;otpSecret:string;fingerprintSecret:string;policy:VerificationPolicy;passwordMinLength?:number;
 email:{send(input:Mail):Promise<void>}};
export function createMemberAccountAccess(options:MemberAccessOptions){
 const {pool,auth,secret,otpSecret,fingerprintSecret}=options,policy=Object.freeze({...options.policy,digits:6});
 validatePolicy(policy);
 if([secret,otpSecret,fingerprintSecret].some(s=>Buffer.byteLength(s)<32)||secret===fingerprintSecret)throw new LoginError('UNAVAILABLE');
 const contactHash=(email:string)=>verificationContactHash(fingerprintSecret,'email',email);
 const proofService=(purpose:'member_access'|'account_email',email:OtpAdapter,operatorDelivery=false)=>createVerificationService({pool,policy,otpSecret,fingerprintSecret,purpose,email,operatorDelivery,
  whatsapp:{async send(){throw new VerificationError('UNAVAILABLE');}},adminAuth:{issuer:'internal-account-access',secret:''}});
 const audit=(db:PoolClient,member:string,event:string,request?:string,actor?:string)=>db.query(
  'INSERT INTO account_access_audit(member_id,event,request_id,actor_member_id) VALUES($1,$2,$3,$4)',[member,event,request??null,actor??null]);
 async function rate(operation:string,subject:string){
  const allowed=await verificationTransaction(pool,async db=>{
   let ok=true;
   const keys=[['global',policy.sendLimit],['subject:'+subject,operation==='verify'?policy.verifyLimit:policy.sendLimit]] as const;
   for(const [scope,limit] of keys){
    const key=createHmac('sha256',fingerprintSecret).update(JSON.stringify(['member-access',operation,scope])).digest();
    const row=(await db.query<{hits:number}>(`INSERT INTO auth_rate_limits(key_hash,hits) VALUES($1,1)
     ON CONFLICT(key_hash) DO UPDATE SET hits=CASE WHEN auth_rate_limits.window_start<=clock_timestamp()-make_interval(secs=>$2)
      THEN 1 ELSE least(auth_rate_limits.hits+1,$3+1) END,
      window_start=CASE WHEN auth_rate_limits.window_start<=clock_timestamp()-make_interval(secs=>$2) THEN clock_timestamp() ELSE auth_rate_limits.window_start END RETURNING hits`,[key,policy.windowSeconds,limit])).rows[0];
    if(row.hits>limit)ok=false;
   }return ok;
  });if(!allowed)throw new LoginError('RATE_LIMITED');
 }
 async function account(db:PoolClient,memberId:string,exclusive=false):Promise<Account>{
  if(!await lockActiveMember(db,memberId))throw new LoginError('UNAUTHORIZED');
  const c=(await db.query<Account>(`SELECT c.*,EXISTS(SELECT 1 FROM verification_superadmins s WHERE s.member_id=c.member_id AND s.enabled) AS superadmin
    FROM login_credentials c WHERE c.member_id=$1 FOR ${exclusive?'UPDATE':'SHARE'} OF c`,[memberId])).rows[0];
  if(!c?.enabled)throw new LoginError('UNAUTHORIZED');return c;
 }
 async function queue(db:PoolClient,c:Account,purpose:'LOGIN'|'EMAIL_CHANGE',kind:string,source:'EMAIL'|'SUPERADMIN'='EMAIL',newEmail?:string,force=false){
  await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['member-account-access:'+c.member_id+':'+purpose]);
  const current=(await db.query<Access>('SELECT *,clock_timestamp() AS now FROM account_access_requests WHERE member_id=$1 AND purpose=$2 FOR UPDATE',[c.member_id,purpose])).rows[0];
  if(current&&!force&&current.credential_version===c.credential_version&&current.state!=='CANCELLED'&&((current.state==='SENDING'&&current.lease_expires_at!>current.now)||current.now.getTime()-current.requested_at.getTime()<policy.cooldownSeconds*1000))return {id:current.id,queued:false};
  const id=current?.id??randomUUID(),hash=contactHash(newEmail??c.email);
  await db.query(`INSERT INTO account_access_requests(id,member_id,purpose,source,kind,credential_version,contact_hash,new_email)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(member_id,purpose) DO UPDATE SET source=excluded.source,kind=excluded.kind,
    credential_version=excluded.credential_version,contact_hash=excluded.contact_hash,new_email=excluded.new_email,
    generation=account_access_requests.generation+1,state='PENDING',process_id=NULL,process_cipher=NULL,challenge_id=NULL,
    lease_token=NULL,lease_expires_at=NULL,next_attempt_at=clock_timestamp(),requested_at=clock_timestamp()`,
    [id,c.member_id,purpose,source,kind,c.credential_version,hash,newEmail??null]);
  return {id,queued:true};
 }
 async function claim(id:string){
  return verificationTransaction(pool,async db=>{
   const first=(await db.query<{member_id:string}>('SELECT member_id FROM account_access_requests WHERE id=$1',[id])).rows[0];if(!first)return null;
   const c=await account(db,first.member_id);
   const r=(await db.query<Access>('SELECT *,clock_timestamp() AS now FROM account_access_requests WHERE id=$1 FOR UPDATE',[id])).rows[0];
   if(r.source!=='EMAIL'||r.credential_version!==c.credential_version||!((r.state==='PENDING'&&r.next_attempt_at<=r.now)||(r.state==='SENDING'&&r.lease_expires_at!<=r.now)))return null;
   if(r.state==='SENDING'){
    await db.query("UPDATE account_access_requests SET state='UNKNOWN',lease_token=NULL,lease_expires_at=NULL WHERE id=$1",[r.id]);
    await audit(db,c.member_id,'DELIVERY_UNKNOWN',r.id);return null;
   }
   const destination=r.new_email??c.email;
   if(!timingSafeEqual(r.contact_hash,contactHash(destination)))throw new LoginError('UNAUTHORIZED');
   const transport=proofService(r.purpose==='LOGIN'?'member_access':'account_email',{async send(){throw new VerificationError('UNAVAILABLE');}});
   const process=await transport.createProcess({email:destination,ip:'::'},db),lease=randomUUID();
   await db.query(`UPDATE account_access_requests SET process_id=$2,process_cipher=$3,challenge_id=NULL,state='SENDING',
    lease_token=$4,lease_expires_at=clock_timestamp()+interval '60 seconds',attempts=attempts+1 WHERE id=$1`,
    [r.id,process.processId,seal(secret,'member-access-process',process.processId,Buffer.from(process.token)),lease]);
   const identity=(await db.query<{member_code:string;name:string|null}>(`SELECT m.member_code,
    (SELECT s.recipient_name FROM registrations reg JOIN order_shipments s ON s.order_id=reg.order_id WHERE reg.member_id=m.id LIMIT 1) AS name
    FROM members m WHERE m.id=$1`,[c.member_id])).rows[0];
   return {r,c,process,lease,destination,identity};
  });
 }
 async function deliver(id:string){
  let claimed:Awaited<ReturnType<typeof claim>>;
  try{claimed=await claim(id);}catch{return false;}
  if(!claimed)return false;
  const {r,process,lease,destination,identity}=claimed;
  let challenge:string|undefined,accepted=false,uncertain=false;
  try{
   const otp=proofService(r.purpose==='LOGIN'?'member_access':'account_email',{async send(m){
    uncertain=true;try{await options.email.send({destination,code:m.code,kind:r.kind,name:identity.name??identity.member_code,memberCode:identity.member_code,signal:m.signal,messageId:process.processId});accepted=true;uncertain=false;}
    catch(error){if(error instanceof SmtpDeliveryError&&error.outcome==='NOT_ACCEPTED')uncertain=false;throw error;}
   }});
   challenge=(await otp.sendOtp(process,{channel:'email',destination,ip:'::'})).challengeId;
  }catch{/* Never persist a plaintext code or pretend failed SMTP was sent. */}
  return verificationTransaction(pool,async db=>{
   // Recheck current member/credential version after the network call.
   let c:Account|undefined;try{c=await account(db,claimed.c.member_id);}catch{/* Cancel stale delivery. */}
   const current=(await db.query<Access>('SELECT *,clock_timestamp() AS now FROM account_access_requests WHERE id=$1 FOR UPDATE',[r.id])).rows[0];
   if(current.lease_token!==lease)return false;
   if(!c||c.credential_version!==current.credential_version){
    await db.query("UPDATE account_access_requests SET state='CANCELLED',lease_token=NULL,lease_expires_at=NULL WHERE id=$1",[r.id]);
    await audit(db,r.member_id,'STALE_SEND',r.id);return false;
   }
   await db.query(`UPDATE account_access_requests SET state=$2,challenge_id=$3,lease_token=NULL,lease_expires_at=NULL,
     next_attempt_at=clock_timestamp()+make_interval(secs=>$4) WHERE id=$1`,[r.id,challenge?'SENT':accepted||uncertain?'UNKNOWN':'PENDING',challenge??null,Math.min(3600,60*2**Math.min(r.attempts,6))]);
   await audit(db,r.member_id,challenge?'SENT':accepted||uncertain?'DELIVERY_UNKNOWN':'RETRY',r.id);return !!challenge;
  });
 }
 async function snapshot(email:string,purpose:'LOGIN'|'EMAIL_CHANGE',memberId?:string){
  return verificationTransaction(pool,async db=>{
   const row=(await db.query<Access&{email:string}>(`SELECT r.*,clock_timestamp() AS now,c.email FROM account_access_requests r
    JOIN login_credentials c ON c.member_id=r.member_id JOIN members m ON m.id=c.member_id
    WHERE r.purpose=$2 AND r.state='SENT' AND c.enabled AND c.credential_version=r.credential_version AND m.status='Aktif'
    AND (($2='LOGIN' AND c.email=$1) OR ($2='EMAIL_CHANGE' AND r.member_id=$3))
    AND r.process_id IS NOT NULL`,[email,purpose,memberId??null])).rows[0];
   if(!row||!row.process_cipher||!row.process_id||!row.challenge_id)throw new LoginError('UNAUTHORIZED');
   const destination=row.new_email??row.email;
   if(!timingSafeEqual(row.contact_hash,contactHash(destination)))throw new LoginError('UNAUTHORIZED');
   return {row,credential:{processId:row.process_id,token:unseal(secret,'member-access-process',row.process_id,row.process_cipher).toString()}};
  });
 }
 const service={
  async prepareSubmission(db:PoolClient,registrationId:string,credential:ProcessCredential,candidateEmail:string){
   const email=normalizeContact('email',candidateEmail),process=await lockVerificationProcess(db,credential,undefined,true);
   if(process.purpose!=='registration'||!timingSafeEqual(process.email_hash,contactHash(email)))throw new LoginError('FORBIDDEN');
   const submitted=(await db.query<{member_id:string}>(`SELECT r.member_id FROM registrations r
    JOIN registration_verifications v ON v.registration_id=r.id
    WHERE r.id=$1 AND v.process_id=$2 AND v.source='DIRECT_SUBMISSION' AND v.proof_id IS NULL`,[registrationId,process.id])).rows[0];
   if(!submitted||!await lockActiveMember(db,submitted.member_id))throw new LoginError('FORBIDDEN');
   if((await db.query('SELECT 1 FROM member_account_onboarding WHERE registration_id=$1',[registrationId])).rowCount)return;
   // Empty verification ref deliberately means UNVERIFIED. Existing reminder
   // policy rejects it; only real Email login may replace it with a proof ref.
   await db.query(`INSERT INTO login_credentials(member_id,email,password_hash,enabled,contact_verification_ref)
    VALUES($1,$2,NULL,true,'')`,[submitted.member_id,email]);
   const c=await account(db,submitted.member_id),request=await queue(db,c,'LOGIN','WELCOME');
   await db.query('INSERT INTO member_account_onboarding(registration_id,member_id,request_id) VALUES($1,$2,$3)',[registrationId,c.member_id,request.id]);
   await audit(db,c.member_id,'ACCOUNT_READY',request.id);
  },
  async prepare(db:PoolClient,registrationId:string,credential:ProcessCredential,candidateEmail:string){
   const verified=await verifiedRegistrationAccount(db,registrationId,credential,candidateEmail,fingerprintSecret);
   if((await db.query('SELECT 1 FROM member_account_onboarding WHERE registration_id=$1',[registrationId])).rowCount)return;
   await db.query(`INSERT INTO login_credentials(member_id,email,password_hash,enabled,contact_verification_ref)
    VALUES($1,$2,NULL,true,$3)`,[verified.member_id,verified.email,'registration:'+registrationId+':proof:'+verified.proof_id]);
   const c=await account(db,verified.member_id),request=await queue(db,c,'LOGIN','WELCOME');
   await db.query('INSERT INTO member_account_onboarding(registration_id,member_id,request_id) VALUES($1,$2,$3)',[registrationId,c.member_id,request.id]);
   await audit(db,c.member_id,'ACCOUNT_READY',request.id);
  },
  async deliverRegistration(registrationId:string){
   const row=(await pool.query<{id:string;state:string;source:string}>(`SELECT r.id,r.state,r.source FROM member_account_onboarding o
    JOIN account_access_requests r ON r.id=o.request_id WHERE o.registration_id=$1`,[registrationId])).rows[0];
   return row&&row.source==='EMAIL'?['SENT','CONSUMED'].includes(row.state)||deliver(row.id):false;
  },
  async request(emailInput:string){
   const email=normalizeContact('email',emailInput);await rate('request',email);
   const found=(await pool.query<{member_id:string}>('SELECT member_id FROM login_credentials WHERE email=$1',[email])).rows[0];
   if(!found)return;
   await verificationTransaction(pool,async db=>{
    let c:Account;try{c=await account(db,found.member_id);}catch{return;}
    if(c.email!==email||c.superadmin||!['Member','Stokis','Master Stokis'].includes(c.role))return;
    const q=await queue(db,c,'LOGIN','LOGIN');if(q.queued)await audit(db,c.member_id,'REQUESTED',q.id);
   });
  },
  async requestPasswordRecovery(emailInput:string){
   const email=normalizeContact('email',emailInput);await rate('password-request',email);
   const found=(await pool.query<{member_id:string}>('SELECT member_id FROM login_credentials WHERE email=$1',[email])).rows[0];
   if(!found)return;
   await verificationTransaction(pool,async db=>{
    let c:Account;try{c=await account(db,found.member_id);}catch{return;}
    if(c.email!==email)return;
    const q=await queue(db,c,'LOGIN','PASSWORD_RECOVERY');
    if(q.queued)await audit(db,c.member_id,'REQUESTED',q.id);
   });
  },
  async recoverPassword(emailInput:string,code:string,password:string){
   const email=normalizeContact('email',emailInput);await rate('password-verify',email);
   if(!Number.isSafeInteger(options.passwordMinLength)||options.passwordMinLength!<1)throw new LoginError('UNAVAILABLE');
   if(!validPasswordInput(password)||password.length<options.passwordMinLength!||!/^\d{6}$/.test(code))throw new LoginError('INVALID_INPUT');
   const {row,credential}=await snapshot(email,'LOGIN');
   if(row.kind!=='PASSWORD_RECOVERY'||row.source!=='EMAIL')throw new LoginError('UNAUTHORIZED');
   const otp=proofService('member_access',{async send(){throw new VerificationError('UNAVAILABLE');}});
   await otp.verifyOtp(credential,{challengeId:row.challenge_id!,code,ip:'::'},async(db,proof)=>{
    const c=await account(db,row.member_id,true);
    const current=(await db.query<Access>('SELECT *,clock_timestamp() AS now FROM account_access_requests WHERE id=$1 FOR UPDATE',[row.id])).rows[0];
    if(current.state!=='SENT'||current.kind!=='PASSWORD_RECOVERY'||current.source!=='EMAIL'||current.process_id!==credential.processId||current.credential_version!==c.credential_version||c.email!==email)throw new LoginError('UNAUTHORIZED');
    // The proof and consumption commit with the password; no session is issued.
    await db.query('INSERT INTO account_access_consumptions(proof_id,process_id,request_id) VALUES($1,$2,$3)',[proof,credential.processId,row.id]);
    const passwordHash=await hashPassword(password);
    await db.query('UPDATE login_credentials SET password_hash=$2,contact_verification_ref=$3 WHERE member_id=$1',[c.member_id,passwordHash,c.contact_verification_ref.trim()||'email-otp:'+proof]);
    await db.query("UPDATE auth_sessions SET state='REVOKED',revoked_at=clock_timestamp() WHERE member_id=$1 AND state<>'REVOKED'",[c.member_id]);
    await db.query("UPDATE trusted_devices SET revoked_at=clock_timestamp(),revoked_by=$1,revoke_reason='Password recovery' WHERE member_id=$1 AND revoked_at IS NULL",[c.member_id]);
    await db.query("UPDATE account_access_requests SET state='CONSUMED' WHERE id=$1",[row.id]);
    await db.query("UPDATE account_access_requests SET state='CANCELLED',lease_token=NULL,lease_expires_at=NULL WHERE member_id=$1 AND purpose='EMAIL_CHANGE'",[c.member_id]);
    await audit(db,c.member_id,'ACCESS_RESET',row.id);
   });
  },
  async login(emailInput:string,code:string,previousCookie:string|null):Promise<LoginResult>{
   const email=normalizeContact('email',emailInput);await rate('verify',email);
   if(!/^[0-9]{6}$/.test(code))throw new LoginError('UNAUTHORIZED');
   const {row,credential}=await snapshot(email,'LOGIN');if(row.kind==='PASSWORD_RECOVERY')throw new LoginError('UNAUTHORIZED');let result:LoginResult|undefined;
   const otp=proofService('member_access',{async send(){throw new VerificationError('UNAVAILABLE');}},row.source==='SUPERADMIN');
   await otp.verifyOtp(credential,{challengeId:row.challenge_id!,code,ip:'::'},async(db,proof)=>{result=await auth.loginWithCode(db,proof,previousCookie);});
   if(!result)throw new LoginError('UNAUTHORIZED');return result;
  },
  async dispatch(limit=10){
   if(!Number.isInteger(limit)||limit<1||limit>50)throw new LoginError('INVALID_INPUT');
   const rows=(await pool.query<{id:string}>(`SELECT r.id FROM account_access_requests r JOIN login_credentials c ON c.member_id=r.member_id
    JOIN members m ON m.id=r.member_id WHERE r.source='EMAIL' AND c.enabled AND c.credential_version=r.credential_version AND m.status='Aktif'
    AND ((r.state='PENDING' AND r.next_attempt_at<=clock_timestamp()) OR(r.state='SENDING' AND r.lease_expires_at<=clock_timestamp()))
    ORDER BY r.next_attempt_at,r.id LIMIT $1`,[limit])).rows;
   let sent=0;for(const row of rows)if(await deliver(row.id))sent++;return {sent};
  },
  async reset(cookie:string|null,memberId:string){
   if(!/^[1-9][0-9]{0,18}$/.test(memberId))throw new LoginError('INVALID_INPUT');
   // Lock target credential before issuing a code; old sessions cannot survive reset.
   const request=await auth.withSession(cookie,async(db,actor)=>{
    if(actor.role!=='Superadmin'||!actor.freshMfa||!await lockActiveMember(db,actor.memberId))throw new LoginError('FORBIDDEN');
    const c=await account(db,memberId,true);
    if(c.superadmin||!c.contact_verification_ref.trim()||!['Member','Stokis','Master Stokis'].includes(c.role)||actor.memberId===c.member_id)throw new LoginError('FORBIDDEN');
    const prior=(await db.query<Access>('SELECT *,clock_timestamp() AS now FROM account_access_requests WHERE member_id=$1 AND purpose=$2 FOR UPDATE',[memberId,'LOGIN'])).rows[0];
    if(prior&&prior.now.getTime()-prior.requested_at.getTime()<policy.cooldownSeconds*1000)throw new LoginError('RATE_LIMITED');
    const updated=(await db.query<Account>('UPDATE login_credentials SET enabled=enabled WHERE member_id=$1 RETURNING *',[memberId])).rows[0];
    await db.query("UPDATE auth_sessions SET state='REVOKED',revoked_at=clock_timestamp() WHERE member_id=$1 AND state<>'REVOKED'",[memberId]);
    await db.query("UPDATE trusted_devices SET revoked_at=clock_timestamp(),revoked_by=$2,revoke_reason='Account access reset' WHERE member_id=$1 AND revoked_at IS NULL",[memberId,actor.memberId]);
    const q=await queue(db,{...updated,superadmin:false},'LOGIN','LOGIN','SUPERADMIN',undefined,true);
    await db.query("UPDATE account_access_requests SET state='CANCELLED' WHERE member_id=$1 AND purpose='EMAIL_CHANGE'",[memberId]);
    await audit(db,memberId,'ACCESS_RESET',q.id,actor.memberId);return {id:q.id,memberId,version:updated.credential_version,email:c.email,actor:actor.memberId};
   });
   let code:string|undefined;
   const otp=proofService('member_access',{async send(m){code=m.code;}},true); // Private one-time operator delivery, NOT an Email provider.
   const process=await otp.createProcess({email:request.email,ip:'::'});
   await verificationTransaction(pool,async db=>{
    const c=await account(db,request.memberId);
    const row=(await db.query<Access>('SELECT * FROM account_access_requests WHERE id=$1 FOR UPDATE',[request.id])).rows[0];
    if(row.source!=='SUPERADMIN'||row.state!=='PENDING'||c.credential_version!==request.version)throw new LoginError('UNAUTHORIZED');
    await db.query(`UPDATE account_access_requests SET process_id=$2,process_cipher=$3,state='SENDING',lease_token=$4,lease_expires_at=clock_timestamp()+interval '60 seconds' WHERE id=$1`,
     [row.id,process.processId,seal(secret,'member-access-process',process.processId,Buffer.from(process.token)),randomUUID()]);
   });
   const challenge=await otp.sendOtp(process,{channel:'email',destination:request.email,ip:'::'});
   await auth.withSession(cookie,async(db,actor)=>{
    if(actor.role!=='Superadmin'||!actor.freshMfa||actor.memberId!==request.actor||!await lockActiveMember(db,actor.memberId))throw new LoginError('FORBIDDEN');
    const c=await account(db,request.memberId);
    const updated=await db.query(`UPDATE account_access_requests SET challenge_id=$2,state='SENT',lease_token=NULL,lease_expires_at=NULL
     WHERE id=$1 AND process_id=$3 AND state='SENDING' AND credential_version=$4`,[request.id,challenge.challengeId,process.processId,c.credential_version]);
    if(!updated.rowCount)throw new LoginError('UNAUTHORIZED');
   });
   if(!code)throw new LoginError('UNAVAILABLE');return {code,expiresIn:policy.otpSeconds};
  },
  async requestEmailChange(cookie:string|null,emailInput:string,memberId?:string){
   const email=normalizeContact('email',emailInput);
   return auth.withSession(cookie,async(db,actor)=>{
    if(!actor.freshMfa||!await lockActiveMember(db,actor.memberId))throw new LoginError('MFA_REQUIRED');
    if(memberId&&(actor.role!=='Superadmin'||!/^[1-9][0-9]{0,18}$/.test(memberId)))throw new LoginError('FORBIDDEN');
    const c=await account(db,memberId??actor.memberId);
    if(c.superadmin||!['Member','Stokis','Master Stokis'].includes(c.role))throw new LoginError('FORBIDDEN');
    if(email===c.email)throw new LoginError('INVALID_INPUT');
    if((await db.query('SELECT 1 FROM login_credentials WHERE email=$1',[email])).rowCount)throw new LoginError('INVALID_INPUT');
    const q=await queue(db,c,'EMAIL_CHANGE','EMAIL_CHANGE','EMAIL',email);
    if(!q.queued)throw new LoginError('RATE_LIMITED');
    if(q.queued)await audit(db,c.member_id,'EMAIL_CHANGE_REQUESTED',q.id,actor.memberId);
    return {status:'ACCEPTED' as const};
   });
  },
  async changeEmail(cookie:string|null,code:string,memberId?:string){
   const actor=await auth.authenticate(cookie);
   await rate('verify-email',actor.memberId);
   if(!/^[0-9]{6}$/.test(code))throw new LoginError('UNAUTHORIZED');
   if(memberId&&(actor.role!=='Superadmin'||!/^[1-9][0-9]{0,18}$/.test(memberId)))throw new LoginError('FORBIDDEN');
   const {row,credential}=await snapshot('','EMAIL_CHANGE',memberId??actor.memberId);
   const otp=proofService('account_email',{async send(){throw new VerificationError('UNAVAILABLE');}});
   await otp.verifyOtp(credential,{challengeId:row.challenge_id!,code,ip:'::'},async(db,proof)=>{
    await auth.withSession(cookie,async(tx,current)=>{
     if(!current.freshMfa||!await lockActiveMember(tx,current.memberId)||(memberId?current.role!=='Superadmin':current.memberId!==row.member_id))throw new LoginError('MFA_REQUIRED');
     const c=await account(tx,row.member_id,true);
     if(c.superadmin||!['Member','Stokis','Master Stokis'].includes(c.role))throw new LoginError('FORBIDDEN');
     const locked=(await tx.query<Access>("SELECT * FROM account_access_requests WHERE id=$1 AND process_id=$2 AND state='SENT' FOR UPDATE",[row.id,row.process_id])).rows[0];
     if(!locked||locked.credential_version!==c.credential_version)throw new LoginError('UNAUTHORIZED');
     await tx.query('INSERT INTO account_access_consumptions(proof_id,process_id,request_id) VALUES($1,$2,$3)',[proof,row.process_id,row.id]);
     await tx.query("UPDATE login_credentials SET email=$2,contact_verification_ref=$3 WHERE member_id=$1",[row.member_id,row.new_email,'account-email:'+proof]);
     await tx.query("UPDATE account_access_requests SET state='CONSUMED' WHERE id=$1",[row.id]);
     await tx.query("UPDATE account_access_requests SET state='CANCELLED' WHERE member_id=$1 AND purpose='LOGIN'",[row.member_id]);
     await tx.query("UPDATE auth_sessions SET state='REVOKED',revoked_at=clock_timestamp() WHERE member_id=$1 AND state<>'REVOKED'",[row.member_id]);
     if(current.role==='Superadmin')await tx.query("UPDATE trusted_devices SET revoked_at=clock_timestamp(),revoked_by=$2,revoke_reason='Verified account email correction' WHERE member_id=$1 AND revoked_at IS NULL",[row.member_id,current.memberId]);
     await audit(tx,row.member_id,'EMAIL_CHANGED',row.id,current.memberId);
    },db);
   });
  },
 };
 return service;
}
