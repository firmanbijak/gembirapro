import type { createLoginActivationService } from '../auth/activation.ts';
import type { createMemberAccountAccess } from '../auth/member-access.ts';
import { assertRegistrationSubmission } from './submission.ts';
import { registrationEmailWarning } from './email.ts';
import { recognizeRegistrationProductSale } from '../commissions/sales.ts';
import { lockActiveMember } from '../member-api/status.ts';
import { createHash, createHmac, randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import type { createLoginService } from "../auth/service.ts";
import { LoginError, readSessionCookie } from "../auth/primitives.ts";
import type { createVoucherPurchaseService } from "../vouchers/purchases.ts";
import { decryptVoucherCode, validId } from "../vouchers/purchase-primitives.ts";
import type { createVerificationService, ProcessCredential } from "../verification/service.ts";
import { assertCandidateVerification, normalizeContact, VerificationError } from "../verification/service.ts";
import { seal, unseal } from "../payments/private-data.ts";
import { validateShippingRecipient, type ShippingRecipient } from "./shipping.ts";
import { withSessionVoucherUse, withVoucherGrantUse, type VoucherUseAuthorization, type VoucherGrant } from "./voucher-authorization.ts";
import { registerWithVoucher, RegistrationError } from "./registration.ts";
import { recordConsent } from "./consent.ts";
import { withDirectVoucherUse } from "./voucher-authorization.ts";
import { registrationLookupLimit } from "./request-limit.ts";
import { assertAddressHierarchy, lookupRegions } from "../addresses/service.ts";

export class FlowError extends Error {
  readonly code: "INVALID_INPUT" | "UNAVAILABLE" | "SPONSOR_UNAVAILABLE" | "FORBIDDEN" | "STALE_FLOW";
  constructor(code: FlowError["code"]) { super(code); this.code=code; }
}
export type FlowDraft = { mode: "referral" | "member"; ref: string; voucherId: string; packageCode: string;
  email: string; recipient: ShippingRecipient };
export type FlowTrust = {
  consent: Readonly<{ version: string; text: string;privacyVersion?:string;privacyText?:string }>;
  defaultSponsor(db: PoolClient): Promise<string>;
  // Implementations must use approved server records, never upload/browser flags.
  assertPackageAndPayment(db: PoolClient, input: { voucherId: string; packageCode: string; ownerId: string }): Promise<void>;
  packagesForVoucher?(db:PoolClient,voucherId:string):Promise<{code:string;name:string}[]>;
};
type Context = { credential: ProcessCredential & {subjectRef:string}; ownerId: string; draftHash: string; consentId: string;
  consentVersion: string; consentHash: string; challengeId?: string; expires: number; grantAuthorization?:string;candidateConfirmed?:boolean;redeemCode?:string;actorId?:string;directSubmission?:boolean };
const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
export function validateFlowDraft(value: unknown): FlowDraft {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new FlowError("INVALID_INPUT");
  const d = value as FlowDraft;
  if (Object.keys(d).sort().join(",") !== "email,mode,packageCode,recipient,ref,voucherId"
    || !["referral", "member"].includes(d.mode) || typeof d.ref !== "string"
    || (d.ref !== "" && !/^HP[0-9]{3,19}$/i.test(d.ref))
    || !validId(d.voucherId) || typeof d.packageCode !== "string"
    || !d.packageCode.trim() || Buffer.byteLength(d.packageCode) > 100) throw new FlowError("INVALID_INPUT");
  const recipient = validateShippingRecipient(d.recipient);
  if(typeof d.email!=='string'||registrationEmailWarning(d.email))throw new FlowError('INVALID_INPUT');
  if (recipient.name.length > 200 || recipient.phone.length > 100 || recipient.address.length > 2000) throw new FlowError("INVALID_INPUT");
  return { mode: d.mode, ref: d.ref.toUpperCase(), voucherId: d.voucherId, packageCode: d.packageCode,
    email: normalizeContact("email", d.email), recipient };
}
export function createRegistrationFlow(options: {
  onboarding?: Pick<ReturnType<typeof createLoginActivationService>, 'prepare' | 'deliverRegistration'> & Partial<Pick<ReturnType<typeof createMemberAccountAccess>,'prepareSubmission'>>;
  directRedeem?:boolean;
  directSubmission?:boolean;
  pool: Pool; auth: Pick<ReturnType<typeof createLoginService>, "withSession">;
  wallet: Pick<ReturnType<typeof createVoucherPurchaseService>, "wallet">;
  verification: () => ReturnType<typeof createVerificationService>;
  secret: string; codeSecret: string; contextSeconds: number; trust?: FlowTrust; closed?:boolean;
  sendConfirmation?:(email:string,token:string)=>Promise<void>;requireCandidateConfirmation?:boolean;
  authorizeCandidate?:(cookie:string|null,voucherId:string,email:string)=>Promise<string>;
}) {
  const { pool, auth, secret, codeSecret } = options;
  if (secret.length < 32 || codeSecret.length < 32 || !Number.isInteger(options.contextSeconds)
    || options.contextSeconds < 1 || options.contextSeconds > 3600
    || (options.directSubmission&&(!options.directRedeem||options.requireCandidateConfirmation))) throw new FlowError("UNAVAILABLE");
  const requireTrust = () => {
    const trust = options.trust;
    if (options.closed || !trust?.consent.version.trim() || !trust.consent.text.trim()) throw new FlowError("UNAVAILABLE");
    return trust;
  };
  async function sponsor(db: PoolClient, ownerId: string | null, mode: string, ref: string) {
    let code = ref.toUpperCase();
    if (mode === "member") {
      if (!ownerId) throw new LoginError("UNAUTHORIZED");
      code = (await db.query<{member_code:string}>("SELECT member_code FROM members WHERE id=$1", [ownerId])).rows[0]?.member_code ?? "";
    } else if (!code) code = await requireTrust().defaultSponsor(db);
    if (!code || !/^HP[0-9]{3,19}$/.test(code)) throw new FlowError("SPONSOR_UNAVAILABLE");
    const row = await db.query("SELECT member_code FROM members WHERE member_code=$1 AND status='Aktif' FOR SHARE", [code]);
    if (!row.rows[0]) throw new FlowError("SPONSOR_UNAVAILABLE");
    return code;
  }
  async function voucher(db: PoolClient, id: string, ownerId: string) {
    const row = (await db.query<{code_ciphertext:Buffer|null}>(`SELECT i.code_ciphertext FROM vouchers v
      JOIN voucher_ownerships w ON w.voucher_id=v.id LEFT JOIN voucher_purchase_issuances i ON i.voucher_id=v.id
      WHERE v.id=$1 AND w.owner_member_id=$2 AND v.payment_confirmed_at IS NOT NULL AND v.blocked_at IS NULL
      AND NOT EXISTS(SELECT 1 FROM voucher_redemptions r WHERE r.voucher_id=v.id)
      AND NOT EXISTS(SELECT 1 FROM ro_pin_redemptions r WHERE r.voucher_id=v.id)`, [id,ownerId])).rows[0];
    if (!row?.code_ciphertext) throw new FlowError("FORBIDDEN");
    return decryptVoucherCode(codeSecret,id,row.code_ciphertext);
  }
  function encode(context: Context) { return seal(secret,"registration-flow","v1",Buffer.from(JSON.stringify(context))).toString("base64url"); }
  async function sponsorName(db:PoolClient,code:string):Promise<string|null>{
    const row=(await db.query<{name:string|null}>(`SELECT coalesce(
      (SELECT recipient_name FROM member_addresses WHERE member_id=m.id),
      (SELECT recipient_name FROM order_shipments WHERE recipient_member_id=m.id ORDER BY order_id LIMIT 1)) AS name
      FROM members m WHERE m.member_code=$1`,[code])).rows[0];
    return row?.name??null;
  }
  function decode(token: string, draft: FlowDraft): Context {
    try {
      if (!token || token.length > 3500) throw new Error();
      const context = JSON.parse(unseal(secret,"registration-flow","v1",Buffer.from(token,"base64url")).toString()) as Context;
      if (context.expires <= Date.now() || context.draftHash !== digest(draft)) throw new Error();
      const trust = requireTrust();
      if (context.consentVersion !== trust.consent.version || context.consentHash !== digest(trust.consent)) throw new Error();
      return context;
    } catch { throw new FlowError("STALE_FLOW"); }
  }
  async function directContext<T>(cookie:string|null,context:Context,draft:FlowDraft,
    action:(db:PoolClient,capability:VoucherUseAuthorization,current:{voucherId:string;ownerId:string;ownerName:string|null})=>Promise<T>){
    if(!context.redeemCode)throw new FlowError('FORBIDDEN');
    const run=(db?:PoolClient,actorId=context.actorId)=>withDirectVoucherUse(pool,{code:context.redeemCode!,codeSecret,actorId},
      (client,cap,current)=>{
        if(current.voucherId!==draft.voucherId)throw new FlowError('FORBIDDEN');
        return action(client,cap,current);
      },db);
    if(draft.mode==='member'){
      if(!context.actorId)throw new FlowError('FORBIDDEN');
      return withSessionVoucherUse(auth,cookie,(db,_cap,actor)=>{
        if(actor.memberId!==context.actorId)throw new FlowError('FORBIDDEN');
        return run(db,actor.memberId);
      });
    }
    // A candidate confirmation link is independent from the sponsor session.
    if(readSessionCookie(cookie))return withSessionVoucherUse(auth,cookie,(db,_cap,actor)=>run(db,context.actorId??actor.memberId));
    return run();
  }
  async function directChoices(cookie:string|null,code:string,mode:string,ref:string){
      requireTrust();
      if(!options.directRedeem||!['referral','member'].includes(mode)||(ref&&!/^HP[0-9]{3,19}$/i.test(ref)))throw new FlowError('INVALID_INPUT');
      await registrationLookupLimit(pool,secret,'voucher');
      const get=async(db:PoolClient,current:{voucherId:string;ownerId:string;ownerName:string|null},actorId:string|null)=>{
        if((await db.query('SELECT 1 FROM voucher_redemptions WHERE voucher_id=$1',[current.voucherId])).rowCount
          ||(await db.query('SELECT 1 FROM ro_pin_redemptions WHERE voucher_id=$1',[current.voucherId])).rowCount)throw new FlowError('FORBIDDEN');
        const trust=requireTrust();
        const packages=trust.packagesForVoucher?await trust.packagesForVoucher(db,current.voucherId):[];
        if(!packages.length)throw new FlowError('FORBIDDEN');
        await trust.assertPackageAndPayment(db,{voucherId:current.voucherId,ownerId:current.ownerId,packageCode:packages[0].code});
        const sponsorCode=await sponsor(db,actorId,mode,ref);
        return {sponsorCode,sponsorName:await sponsorName(db,sponsorCode),authenticated:!!actorId,authorized:true,ready:true,
          consent:trust.consent,vouchers:[{id:current.voucherId,label:'PIN tervalidasi'}],packages,nextAfterId:null,ownerName:current.ownerName};
      };
      if(mode==='member'||readSessionCookie(cookie)){
        return withSessionVoucherUse(auth,cookie,(db,_cap,actor)=>withDirectVoucherUse(pool,{code,codeSecret,actorId:actor.memberId},
          (client,_direct,current)=>get(client,current,actor.memberId),db));
      }
      return withDirectVoucherUse(pool,{code,codeSecret},(db,_cap,current)=>get(db,current,null));
    }
  async function prepareDirect(cookie:string|null,draft:FlowDraft,code:string):Promise<Omit<Context,'credential'>>{
    const trust=requireTrust();
    if(!draft.recipient.addressDetails)throw new FlowError('INVALID_INPUT');
    const choices=await directChoices(cookie,code,draft.mode,draft.ref);
    if(choices.vouchers[0]?.id!==draft.voucherId||!choices.packages.some(p=>p.code===draft.packageCode))throw new FlowError('FORBIDDEN');
    const client=await pool.connect();
    try{await assertAddressHierarchy(client,draft.recipient.addressDetails);}finally{client.release();}
    const actorId=draft.mode==='member'||readSessionCookie(cookie)?await auth.withSession(cookie,async(_db,actor)=>actor.memberId):undefined;
    return {ownerId:'',actorId,redeemCode:code,draftHash:digest(draft),consentId:randomUUID(),
      consentVersion:trust.consent.version,consentHash:digest(trust.consent),expires:Date.now()+options.contextSeconds*1000,
      ...(options.directSubmission?{directSubmission:true}:{})};
  }
  async function checkOwner(cookie: string | null, context: Context, draft:FlowDraft) {
    if(context.redeemCode)return directContext(cookie,context,draft,async()=>{});
    if(context.grantAuthorization){
      await withVoucherGrantUse(pool,{authorization:context.grantAuthorization,email:draft.email,secret},async(_db,_cap,grant)=>{
        if(grant.owner_member_id!==context.ownerId||grant.voucher_id!==draft.voucherId)throw new FlowError('FORBIDDEN');
      });return;
    }
    await auth.withSession(cookie, async (_db, actor) => {
      if(!await lockActiveMember(_db,actor.memberId))throw new FlowError("FORBIDDEN");
      if (context.ownerId !== actor.memberId) throw new FlowError("FORBIDDEN");
    });
  }
  return {
    directRedeem:options.directRedeem===true,
    directSubmission:options.directSubmission===true,
    requireTrust,
    async submit(cookie:string|null,raw:unknown,redeemCode:string,idempotencyKey:string,accepted:unknown){
      requireTrust();const draft=validateFlowDraft(raw);
      if(!options.directSubmission||accepted!==true||!/^[-A-Za-z0-9_]{16,100}$/.test(idempotencyKey)
        ||!/^[-A-Za-z0-9_]{43}$/.test(redeemCode))throw new FlowError('INVALID_INPUT');
      await registrationLookupLimit(pool,secret,'submit');
      const key=createHmac('sha256',secret).update('registration-submit:'+idempotencyKey).digest();
      const hash=Buffer.from(digest({draft,codeHash:digest(redeemCode)}),'hex');
      const existing=(await pool.query<{request_hash:Buffer;encrypted_context:string}>(
        'SELECT request_hash,encrypted_context FROM registration_submissions WHERE key_hash=$1',[key])).rows[0];
      if(existing){
        if(!existing.request_hash.equals(hash))throw new RegistrationError('IDEMPOTENCY_CONFLICT');
        return this.finish(cookie,existing.encrypted_context,draft,true);
      }
      // Preflight releases its connections before intent creation. Concurrent
      // submissions cannot exhaust the small runtime pool by nesting checkouts.
      const prepared=await prepareDirect(cookie,draft,redeemCode);
      const db=await pool.connect();let token:string;
      try{
        await db.query('BEGIN');
        const locked=(await db.query<{locked:boolean}>('SELECT pg_try_advisory_xact_lock(hashtextextended($1,0)) AS locked',[key.toString('hex')])).rows[0].locked;
        if(!locked)throw new VerificationError('RATE_LIMITED');
        const previous=(await db.query<{request_hash:Buffer;encrypted_context:string}>(
          'SELECT request_hash,encrypted_context FROM registration_submissions WHERE key_hash=$1',[key])).rows[0];
        if(previous){
          if(!previous.request_hash.equals(hash))throw new RegistrationError('IDEMPOTENCY_CONFLICT');
          token=previous.encrypted_context;
        }else{
          const credential=await options.verification().createProcess({email:draft.email,ip:'0.0.0.0'},db);
          const context:Context={...prepared,credential};token=encode(context);
          await db.query(`INSERT INTO registration_submissions(key_hash,request_hash,process_id,voucher_id,encrypted_context)
            VALUES($1,$2,$3,$4,$5)`,[key,hash,context.credential.processId,draft.voucherId,token]);
        }
        await db.query('COMMIT');
      }catch(error){await db.query('ROLLBACK');throw error;}finally{db.release();}
      return this.finish(cookie,token,draft,true);
    },
    async resume(confirmation:string){
      requireTrust();
      if(!confirmation||confirmation.length>20000)throw new FlowError('STALE_FLOW');
      let value:{context:Context;draft:FlowDraft};
      try{value=JSON.parse(unseal(secret,'candidate-confirmation','v1',Buffer.from(confirmation,'base64url')).toString());}
      catch{throw new FlowError('STALE_FLOW');}
      const draft=validateFlowDraft(value.draft);const token=encode({...value.context,candidateConfirmed:true});decode(token,draft);
      if(value.context.redeemCode){
        const candidateDraft={...draft,mode:'referral' as const};
        if(draft.mode==='member'){
          const member=(await pool.query<{member_code:string}>("SELECT member_code FROM members WHERE id=$1 AND status='Aktif'",[value.context.actorId])).rows[0];
          if(!member)throw new FlowError('SPONSOR_UNAVAILABLE');candidateDraft.ref=member.member_code;
        }
        // The candidate does not inherit or need the sponsor login session.
        const candidateContext={...value.context,candidateConfirmed:true,draftHash:digest(candidateDraft)};
        const candidateToken=encode(candidateContext);
        const choices=await this.directChoices(null,value.context.redeemCode,candidateDraft.mode,candidateDraft.ref);
        return {token:candidateToken,draft:candidateDraft,choices};
      }
      if(!value.context.grantAuthorization)throw new FlowError('FORBIDDEN');
      let referral=draft.ref;
      if(draft.mode==='member'){
        const owner=(await pool.query<{member_code:string}>("SELECT member_code FROM members WHERE id=$1 AND status='Aktif'",[value.context.ownerId])).rows[0];
        if(!owner)throw new FlowError('SPONSOR_UNAVAILABLE');referral=owner.member_code;
      }
      const choices=await this.grantChoices(value.context.grantAuthorization,draft.email,referral);
      return {token,draft,choices};
    },
    async choices(cookie: string | null, mode: string, ref: string, afterId?: string) {
      if (!["referral","member"].includes(mode) || (ref && !/^HP[0-9]{3,19}$/i.test(ref))) throw new FlowError("INVALID_INPUT");
      const loggedIn = mode === "member" || !!readSessionCookie(cookie);
      const get = async (db: PoolClient, ownerId: string | null) => {
        const sponsorCode=await sponsor(db,ownerId,mode,ref);
        return {sponsorCode,sponsorName:await sponsorName(db,sponsorCode),
        packages: (await db.query<{code:string;name:string}>("SELECT code,name FROM packages WHERE kind='REGISTRATION' AND is_active ORDER BY code")).rows,
      };};
      const choice = loggedIn ? await auth.withSession(cookie,(db,actor)=>get(db,actor.memberId)) : await (async()=>{
        const db=await pool.connect();try{return await get(db,null);}finally{db.release();}
      })();
      const wallet = loggedIn ? await options.wallet.wallet(cookie,{limit:100,afterId}) : null;
      return { ...choice, authenticated:loggedIn, ready:!!options.trust&&!options.closed,
        consent:options.trust?.consent ?? null,
        vouchers:wallet?.vouchers.filter(v=>v.status==='Available'&&v.code).map(v=>({id:v.voucherId,...(options.directRedeem?{redeemCode:v.code!}:{}),label:`PIN ••••${v.code!.slice(-4)}`})) ?? [],
        nextAfterId:wallet?.nextAfterId ?? null };
    },
    async addressChoices(query:unknown){
      await registrationLookupLimit(pool,secret,'address');
      return {regions:await lookupRegions(pool,query)};
    },
    directChoices,
    async grantChoices(authorization:string,email:string,ref:string){
      if(options.directRedeem)throw new FlowError('FORBIDDEN');
      if(ref&&!/^HP[0-9]{3,19}$/i.test(ref))throw new FlowError('INVALID_INPUT');
      return withVoucherGrantUse(pool,{authorization,email,secret},async(db,_cap,grant)=>{
        if(grant.consumed_registration_id)throw new FlowError('FORBIDDEN');
        await voucher(db,grant.voucher_id,grant.owner_member_id);
        const sponsorCode=await sponsor(db,null,'referral',ref);
        return {sponsorCode,sponsorName:await sponsorName(db,sponsorCode),authenticated:false,authorized:true,
          ready:!!options.trust&&!options.closed,consent:options.trust?.consent??null,
          vouchers:[{id:grant.voucher_id,label:`PIN #${grant.voucher_id} · Diizinkan pemilik`}],nextAfterId:null,
          packages:options.trust?.packagesForVoucher?await options.trust.packagesForVoucher(db,grant.voucher_id):
            (await db.query<{code:string;name:string}>("SELECT code,name FROM packages WHERE kind='REGISTRATION' AND is_active ORDER BY code")).rows};
      });
    },
    async start(cookie: string | null, raw: unknown, authorization?:string,transaction?:PoolClient) {
      const trust=requireTrust();const draft=validateFlowDraft(raw);
      if(options.directRedeem){
        if(!authorization||!draft.recipient.addressDetails)throw new FlowError('INVALID_INPUT');
        // argument is a redeem secret in direct mode, never a grant/owner claim.
        const prepared=await prepareDirect(cookie,draft,authorization);
        const credential=await options.verification().createProcess({email:draft.email,ip:'0.0.0.0'},transaction);
        const context:Context={...prepared,credential};
        if(options.requireCandidateConfirmation){
          if(!options.sendConfirmation)throw new FlowError('UNAVAILABLE');
          const confirmation=seal(secret,'candidate-confirmation','v1',Buffer.from(JSON.stringify({context,draft}))).toString('base64url');
          await options.sendConfirmation(draft.email,confirmation);
        }
        return encode(context);
      }
      const check=async(db:PoolClient,owner:string)=>{
        if(!await lockActiveMember(db,owner))throw new FlowError("FORBIDDEN");
        await sponsor(db,owner,draft.mode,draft.ref);await voucher(db,draft.voucherId,owner);
        await trust.assertPackageAndPayment(db,{...draft,ownerId:owner});return owner;
      };
      if(authorization&&draft.mode!=='referral')throw new FlowError('FORBIDDEN');
      const ownerId=authorization?await withVoucherGrantUse(pool,{authorization,email:draft.email,secret},(db,_cap,grant)=>{
        if(grant.voucher_id!==draft.voucherId||grant.consumed_registration_id)throw new FlowError('FORBIDDEN');
        return check(db,grant.owner_member_id);
      }):await auth.withSession(cookie,(db,actor)=>check(db,actor.memberId));
      if(!authorization&&options.requireCandidateConfirmation&&options.authorizeCandidate){
        authorization=await options.authorizeCandidate(cookie,draft.voucherId,draft.email);
      }
      // A shared server bucket is deliberately conservative: no untrusted forwarded IP.
      const credential=await options.verification().createProcess({email:draft.email,ip:"0.0.0.0"});
      const context:Context={credential,ownerId,draftHash:digest(draft),consentId:randomUUID(),consentVersion:trust.consent.version,
        consentHash:digest(trust.consent),expires:Date.now()+options.contextSeconds*1000,grantAuthorization:authorization};
      if(options.requireCandidateConfirmation){
        if(!options.sendConfirmation||!authorization)throw new FlowError('UNAVAILABLE');
        const confirmation=seal(secret,'candidate-confirmation','v1',Buffer.from(JSON.stringify({context,draft}))).toString('base64url');
        await options.sendConfirmation(draft.email,confirmation);
      }
      return encode(context);
    },
    async verify(cookie: string | null, token: string, raw: unknown, action: "send"|"verify"|"manual"|"status", data: Record<string,unknown>) {
      requireTrust();const draft=validateFlowDraft(raw);const context=decode(token,draft);await checkOwner(cookie,context,draft);
      if(options.requireCandidateConfirmation&&!context.candidateConfirmed)throw new FlowError('FORBIDDEN');
      const service=options.verification();
      if(action==='send'){
        const sent=await service.sendOtp(context.credential,{channel:'email',destination:draft.email,ip:'0.0.0.0'});
        return {token:encode({...context,challengeId:sent.challengeId}),status:'Sent'};
      }
      if(action==='verify'){
        if(!context.challengeId||typeof data.code!=='string')throw new FlowError('INVALID_INPUT');
        await service.verifyOtp(context.credential,{challengeId:context.challengeId,code:data.code,ip:'0.0.0.0'});
        return {status:'Verified'};
      }
      if(action==='manual'){
        if(typeof data.reason!=='string'||typeof data.evidenceRef!=='string')throw new FlowError('INVALID_INPUT');
        await service.requestManual(context.credential,{channel:'email',reason:data.reason,evidenceRef:data.evidenceRef,ip:'0.0.0.0'});
        return {status:'Pending'};
      }
      const inContext=<T>(action:(db:PoolClient)=>Promise<T>)=>context.redeemCode?directContext(cookie,context,draft,db=>action(db)):context.grantAuthorization?
        withVoucherGrantUse(pool,{authorization:context.grantAuthorization,email:draft.email,secret},db=>action(db)):
        auth.withSession(cookie,db=>action(db));
      try {
        await inContext(db=>assertCandidateVerification(db,context.credential,context.credential.subjectRef));
        return {status:'Verified'};
      } catch(error) {
        if(!(error instanceof VerificationError) || error.code!=='INVALID_PROOF')throw error;
        return inContext(async db=>{
          const request=(await db.query<{status:string}>('SELECT status FROM manual_verification_requests WHERE process_id=$1 ORDER BY created_at DESC LIMIT 1',[context.credential.processId])).rows[0];
          if(request?.status==='Rejected')return {status:'Rejected'};
          if(request?.status==='Approved')return {status:'Expired'};
          return {status:'Pending'};
        });
      }
    },
    async complete(cookie:string|null,token:string,raw:unknown,code:unknown){
      const context=decode(token,validateFlowDraft(raw));const db=await pool.connect();
      const key=`complete-registration:${context.credential.processId}`;
      try{
        const locked=(await db.query<{locked:boolean}>('SELECT pg_try_advisory_lock(hashtextextended($1,0)) AS locked',[key])).rows[0].locked;
        if(!locked)throw new VerificationError('RATE_LIMITED');
        try{return await this.finish(cookie,token,raw,true);}
        catch(error){if(!(error instanceof VerificationError)||error.code!=='INVALID_PROOF')throw error;}
        if(typeof code!=='string')throw new FlowError('INVALID_INPUT');
        await this.verify(cookie,token,raw,'verify',{code});
        return await this.finish(cookie,token,raw,true);
      }finally{try{await db.query('SELECT pg_advisory_unlock(hashtextextended($1,0))',[key]);}finally{db.release();}}
    },
    async finish(cookie: string | null, token: string, raw: unknown, accepted: unknown): Promise<Awaited<ReturnType<typeof registerWithVoucher>> & {accountAccess?: 'EMAIL_SENT' | 'EMAIL_PENDING'}> {
      const trust=requireTrust();const draft=validateFlowDraft(raw);const context=decode(token,draft);
      if(accepted!==true)throw new FlowError('INVALID_INPUT');
      if(options.requireCandidateConfirmation&&!context.candidateConfirmed)throw new FlowError('FORBIDDEN');
      const run=async(db:PoolClient,capability:VoucherUseAuthorization,ownerId:string,grant?:VoucherGrant)=>{
        if((!context.redeemCode&&ownerId!==context.ownerId)||(grant&&grant.voucher_id!==draft.voucherId))throw new FlowError('FORBIDDEN');
        const sponsorCode=await sponsor(db,context.redeemCode?(context.actorId??null):ownerId,draft.mode,draft.ref);
        // Serialize identical finish requests before consent and consumed-proof checks.
        await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[`registration-flow:${context.credential.processId}`]);
        const previous=(await db.query('SELECT registration_id FROM registration_verifications WHERE process_id=$1',[context.credential.processId])).rows[0];
        if(context.directSubmission)await assertRegistrationSubmission(db,context.credential,context.credential.subjectRef,previous?.registration_id);
        else await assertCandidateVerification(db,context.credential,context.credential.subjectRef,previous?.registration_id);
        // Trust adapter must verify the original package transaction on retries too.
        await trust.assertPackageAndPayment(db,{...draft,ownerId});
        const code=(await db.query<{code_ciphertext:Buffer}>(`SELECT i.code_ciphertext FROM voucher_purchase_issuances i
          JOIN voucher_ownerships w ON w.voucher_id=i.voucher_id WHERE i.voucher_id=$1 AND w.owner_member_id=$2`,[draft.voucherId,ownerId])).rows[0];
        if(!code)throw new FlowError('FORBIDDEN');
        const consent=await recordConsent(pool,{verifiedSubjectRef:context.credential.subjectRef,
          consentVersion:trust.consent.version,accepted:true},db,context.consentId);
        if(trust.consent.privacyVersion){
          const privacyId=Buffer.from(createHash('sha256').update(context.consentId+':privacy').digest().subarray(0,16));
          privacyId[6]=(privacyId[6]&15)|64;privacyId[8]=(privacyId[8]&63)|128;
          const hex=privacyId.toString('hex');const id=`${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
          await recordConsent(pool,{verifiedSubjectRef:context.credential.subjectRef,consentVersion:trust.consent.privacyVersion,accepted:true},db,id);
        }
        const result=await registerWithVoucher(pool,{sponsorCode,packageCode:draft.packageCode,
          voucherCode:decryptVoucherCode(codeSecret,draft.voucherId,code.code_ciphertext),idempotencyKey:context.credential.processId,
          verifiedSubjectRef:context.credential.subjectRef,voucherAuthorization:capability,recipient:draft.recipient,
          verification:context.credential,directSubmission:context.directSubmission,consentRecordId:consent.consentRecordId,requiredConsentVersion:trust.consent.version},db);
        if(!result.replayed){
          const order=(await db.query<{order_id:string}>('SELECT order_id FROM registrations WHERE id=$1',[result.registrationId])).rows[0];
          await recognizeRegistrationProductSale(pool,db,order.order_id);
        }
        if(grant){
          if(grant.consumed_registration_id&&grant.consumed_registration_id!==result.registrationId)throw new FlowError('FORBIDDEN');
          if(!grant.consumed_registration_id){
            await db.query('UPDATE registration_voucher_grants SET consumed_registration_id=$2 WHERE id=$1',[grant.id,result.registrationId]);
            await db.query("INSERT INTO registration_voucher_grant_audit(grant_id,event,actor_ref) VALUES($1,'CONSUMED',$2)",[grant.id,`process:${context.credential.processId}`]);
          }
        }
        if(options.onboarding){
          if(context.directSubmission){
            if(!options.onboarding.prepareSubmission)throw new FlowError('UNAVAILABLE');
            await options.onboarding.prepareSubmission(db,result.registrationId,context.credential,draft.email);
          }else await options.onboarding.prepare(db,result.registrationId,context.credential,draft.email);
        }
        return result;
      };
      const result=await (context.redeemCode?directContext(cookie,context,draft,(db,cap,current)=>run(db,cap,current.ownerId)):context.grantAuthorization?withVoucherGrantUse(pool,{authorization:context.grantAuthorization,email:draft.email,secret},(db,cap,grant)=>run(db,cap,grant.owner_member_id,grant)):
        withSessionVoucherUse(auth,cookie,(db,cap,actor)=>run(db,cap,actor.memberId)));
      if(options.onboarding){
        // Transaction has committed. SMTP failure cannot undo the valid registration.
        let delivered=false;try{delivered=await options.onboarding.deliverRegistration(result.registrationId);}catch{/* Retry via the durable queue. */}
        return {...result,accountAccess:delivered?'EMAIL_SENT':'EMAIL_PENDING'};
      }
      return result;
    },
  };
}
