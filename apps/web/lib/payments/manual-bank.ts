import { lockActiveMember } from '../member-api/status.ts';
import { randomUUID } from "node:crypto";
import type { Pool,PoolClient } from "pg";
import type { createLoginService,AuthenticatedSession } from "../auth/service.ts";
import { verificationTransaction } from "../verification/service.ts";
import { createVoucherPurchaseService } from "../vouchers/purchases.ts";
import { validId,validMoney,sha256,type VerifiedCompanyPayment } from "../vouchers/purchase-primitives.ts";
import { ManualPaymentError,privateHash,seal,unseal,text,idempotencyKey } from "./private-data.ts";
import { validateProof,type ProofStorage } from "./proof-storage.ts";
import type { createTransactionNotifier } from "./notifications.ts";

export type BankInput={code:string;bankCode:string;bankName:string;accountNumber:string;holderName:string;enabled:boolean;reason:string};
export type ManagedBank={id:string;code:string;version:number;bankCode:string;bankName:string;accountNumber:string;holderName:string;enabled:boolean};
export type DecisionInput={decision:'APPROVED'|'REJECTED';reason:string;idempotencyKey:string;
  bankAccountId?:string;statementRef?:string;transactionRef?:string;amountIdr?:string};
type BankRow={id:string;code:string;version:number;details_ciphertext:Buffer;account_hash:Buffer;enabled:boolean};
type ManualOrder={order_id:string;bank_account_id:string;status:string;buyer_member_id:string;payable_total_idr:string;voucher_quantity:number};
const statuses:Record<string,string>={WAITING_PAYMENT:'Menunggu Pembayaran',WAITING_VERIFICATION:'Menunggu Verifikasi',PAID:'Lunas',REJECTED:'Ditolak'};
function requireAdmin(actor:AuthenticatedSession){
  if(actor.role!=='Superadmin')throw new ManualPaymentError('FORBIDDEN');
  if(!actor.freshMfa)throw new ManualPaymentError('MFA_REQUIRED');
}
export function validateBank(input:BankInput):BankInput {
  for(const [value,max] of [[input?.bankCode,100],[input?.bankName,200],[input?.holderName,200],[input?.reason,1000]] as const)text(value,max);
  if(!/^[A-Za-z0-9._:-]{1,100}$/.test(input.code)||typeof input.enabled!=='boolean'
    ||typeof input.accountNumber!=='string'||!/^[A-Za-z0-9 -]{3,64}$/.test(input.accountNumber))throw new ManualPaymentError('INVALID_INPUT');
  return Object.freeze({...input});
}
export function createManualBankService(options:{pool:Pool;auth:Pick<ReturnType<typeof createLoginService>,'withSession'>;
  codeSecret:string;privateSecret:string;storage:ProofStorage;notifier:ReturnType<typeof createTransactionNotifier>}){
  const {pool,auth,privateSecret,storage,notifier}=options;
  if(Buffer.byteLength(privateSecret)<32||privateSecret===options.codeSecret)throw new ManualPaymentError('UNAVAILABLE');
  // No public attestation constructor: only this closure can attest an audited manual decision.
  const capabilities=new WeakMap<object,{db:PoolClient;decisionId:string;payment:VerifiedCompanyPayment}>();
  const purchases=createVoucherPurchaseService({pool,auth,codeSecret:options.codeSecret,payments:{async verify(notification){
    const entry=typeof notification==='object'&&notification!==null?capabilities.get(notification):undefined;
    if(!entry)throw new ManualPaymentError('FORBIDDEN');
    capabilities.delete(notification as object);
    const decision=await entry.db.query("SELECT id FROM manual_vc_decisions WHERE id=$1 AND decision='APPROVED'",[entry.decisionId]);
    if(!decision.rowCount)throw new ManualPaymentError('FORBIDDEN');
    return entry.payment;
  }}});
  function bankDetails(bank:BankRow){return JSON.parse(unseal(privateSecret,'bank',`${bank.code}:${bank.version}`,bank.details_ciphertext).toString()) as BankInput;}
  async function bank(db:PoolClient,id:string){
    const row=(await db.query<BankRow>('SELECT * FROM company_bank_accounts WHERE id=$1',[id])).rows[0];
    if(!row)throw new ManualPaymentError('NOT_FOUND');return row;
  }
  async function load(db:PoolClient,id:string,lock=false):Promise<ManualOrder>{
    if(!validId(id))throw new ManualPaymentError('INVALID_INPUT');
    const row=(await db.query<ManualOrder>(`SELECT m.*,d.buyer_member_id,g.payable_total_idr,g.voucher_quantity
      FROM manual_vc_orders m JOIN voucher_purchase_details d ON d.order_id=m.order_id
      JOIN voucher_purchase_groups g ON g.id=d.group_id WHERE m.order_id=$1 ${lock?'FOR UPDATE OF m':''}`,[id])).rows[0];
    if(!row)throw new ManualPaymentError('NOT_FOUND');return row;
  }
  function canRead(actor:AuthenticatedSession,order:ManualOrder){if(actor.memberId!==order.buyer_member_id&&actor.role!=='Superadmin')throw new ManualPaymentError('NOT_FOUND');}
  async function audit(db:PoolClient,actor:string,event:string,orderId:string|null,bankId:string|null){
    await db.query('INSERT INTO manual_vc_audit(actor_member_id,event,order_id,bank_account_id) VALUES($1,$2,$3,$4)',[actor,event,orderId,bankId]);
  }
  async function view(db:PoolClient,order:ManualOrder){
    const account=await bank(db,order.bank_account_id);const details=bankDetails(account);
    const decision=(await db.query<{decision:string;decided_at:Date;evidence_ciphertext:Buffer}>(
      'SELECT decision,decided_at,evidence_ciphertext FROM manual_vc_decisions WHERE order_id=$1',[order.order_id])).rows[0];
    const reason=decision?JSON.parse(unseal(privateSecret,'decision',order.order_id,decision.evidence_ciphertext).toString()).reason as string:null;
    return {orderId:order.order_id,status:statuses[order.status],amountIdr:order.payable_total_idr,voucherQuantity:order.voucher_quantity,
      bank:{id:account.id,bankCode:details.bankCode,bankName:details.bankName,accountNumber:details.accountNumber,holderName:details.holderName},
      decision:decision?{decision:decision.decision,decidedAt:decision.decided_at,reason}:null};
  }
  return {
    async configureBank(cookie:string|null,input:BankInput){
      const value=validateBank(input);
      return auth.withSession(cookie,async(db,actor)=>{
        requireAdmin(actor);
        await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[`company-bank:${value.code}`]);
        const version=(await db.query<{v:number}>('SELECT coalesce(max(version),0)+1 AS v FROM company_bank_accounts WHERE code=$1',[value.code])).rows[0].v;
        const hash=privateHash(privateSecret,'bank-account',JSON.stringify([value.bankCode.trim().toUpperCase(),value.accountNumber.replace(/[ -]/g,'').toUpperCase()]));
        const row=(await db.query<{id:string}>(`INSERT INTO company_bank_accounts(code,version,details_ciphertext,account_hash,enabled,configured_by)
          VALUES($1,$2,$3,$4,$5,$6) RETURNING id`,[value.code,version,seal(privateSecret,'bank',`${value.code}:${version}`,Buffer.from(JSON.stringify(value))),hash,value.enabled,actor.memberId])).rows[0];
        await audit(db,actor.memberId,'BANK_CONFIGURED',null,row.id);return {bankAccountId:row.id,version,enabled:value.enabled};
      });
    },
    async listBanks(cookie:string|null){
      return auth.withSession(cookie,async(db)=>{
        const rows=await db.query<BankRow>(`SELECT * FROM (SELECT DISTINCT ON(code) * FROM company_bank_accounts ORDER BY code,version DESC) b WHERE enabled ORDER BY code`);
        return rows.rows.map(row=>{const d=bankDetails(row);return {id:row.id,bankCode:d.bankCode,bankName:d.bankName,accountNumber:d.accountNumber,holderName:d.holderName};});
      });
    },
    async listManagedBanks(cookie:string|null):Promise<ManagedBank[]>{
      return auth.withSession(cookie,async(db,actor)=>{
        requireAdmin(actor);
        const rows=await db.query<BankRow>('SELECT DISTINCT ON(code) * FROM company_bank_accounts ORDER BY code,version DESC');
        return rows.rows.map(row=>{const d=bankDetails(row);return {id:row.id,code:row.code,version:row.version,
          bankCode:d.bankCode,bankName:d.bankName,accountNumber:d.accountNumber,holderName:d.holderName,enabled:row.enabled};});
      });
    },
    async createOrder(cookie:string|null,input:{groupId:string;bankAccountId:string;idempotencyKey:string}){
      if(!input||!validId(input.bankAccountId))throw new ManualPaymentError('INVALID_INPUT');
      const selectedBank=input.bankAccountId;const request={groupId:input.groupId,idempotencyKey:input.idempotencyKey};
      return verificationTransaction(pool,async(db)=>{
        const core=await purchases.createOrder(cookie,request,db);
        const existing=await db.query('SELECT bank_account_id FROM manual_vc_orders WHERE order_id=$1',[core.orderId]);
        if(existing.rows[0]){
          if(existing.rows[0].bank_account_id!==selectedBank)throw new ManualPaymentError('CONFLICT');
          return view(db,await load(db,core.orderId));
        }
        const account=await bank(db,selectedBank);
        await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[`company-bank:${account.code}`]);
        const head=(await db.query<{id:string;enabled:boolean}>('SELECT id,enabled FROM company_bank_accounts WHERE code=$1 ORDER BY version DESC LIMIT 1',[account.code])).rows[0];
        if(head.id!==account.id||!head.enabled||core.status!=='payment_pending')throw new ManualPaymentError('CONFLICT');
        await db.query("INSERT INTO manual_vc_orders(order_id,bank_account_id,status) VALUES($1,$2,'WAITING_PAYMENT')",[core.orderId,account.id]);
        const order=await load(db,core.orderId);await audit(db,order.buyer_member_id,'ORDER_CREATED',order.order_id,account.id);
        await notifier.enqueue(db,order.order_id,order.buyer_member_id,'ORDER_CREATED');return view(db,order);
      });
    },
    async getOrder(cookie:string|null,orderId:string){return auth.withSession(cookie,async(db,actor)=>{const order=await load(db,orderId);canRead(actor,order);return view(db,order);});},
    async listOrders(cookie:string|null,afterId='0'){
      if(afterId!=='0'&&!validId(afterId))throw new ManualPaymentError('INVALID_INPUT');
      return auth.withSession(cookie,async(db,actor)=>{
        const rows=await db.query<{order_id:string;status:string}>(`SELECT m.order_id,m.status FROM manual_vc_orders m
          JOIN voucher_purchase_details d ON d.order_id=m.order_id WHERE m.order_id>$1 AND ($2::boolean OR d.buyer_member_id=$3)
          ORDER BY m.order_id LIMIT 25`,[afterId,actor.role==='Superadmin',actor.memberId]);
        return rows.rows.map(row=>({orderId:row.order_id,status:statuses[row.status]}));
      });
    },
    async submitProof(cookie:string|null,orderId:string,input:{bytes:Buffer;contentType:string;idempotencyKey:string}){
      validateProof(input.bytes,input.contentType);idempotencyKey(input.idempotencyKey);
      const bytes=Buffer.from(input.bytes);const contentType=input.contentType;const keyHash=sha256(input.idempotencyKey);const hash=sha256(bytes.toString('base64'));
      let created:string|undefined;
      try{return await auth.withSession(cookie,async(db,actor)=>{
        if(!await lockActiveMember(db,actor.memberId))throw new ManualPaymentError('FORBIDDEN');
        const order=await load(db,orderId,true);if(actor.memberId!==order.buyer_member_id)throw new ManualPaymentError('NOT_FOUND');
        const existing=(await db.query<{id:string;key_hash:Buffer;content_hash:Buffer;content_type:string}>('SELECT * FROM manual_vc_submissions WHERE order_id=$1',[orderId])).rows[0];
        if(existing){
          if(!existing.key_hash.equals(keyHash)||!existing.content_hash.equals(hash)||existing.content_type!==contentType)throw new ManualPaymentError('CONFLICT');
          return {submissionId:existing.id,status:statuses[order.status],replayed:true};
        }
        if(order.status!=='WAITING_PAYMENT')throw new ManualPaymentError('CONFLICT');
        const id=randomUUID();await storage.write(id,seal(privateSecret,'proof',id,bytes));created=id;
        await db.query(`INSERT INTO manual_vc_submissions(id,order_id,submitted_by,storage_key,content_hash,content_type,byte_length,key_hash)
          VALUES($1,$2,$3,$1,$4,$5,$6,$7)`,[id,orderId,actor.memberId,hash,contentType,bytes.length,keyHash]);
        await db.query("UPDATE manual_vc_orders SET status='WAITING_VERIFICATION' WHERE order_id=$1",[orderId]);
        await audit(db,actor.memberId,'PROOF_SUBMITTED',orderId,order.bank_account_id);
        await notifier.enqueue(db,orderId,order.buyer_member_id,'PAYMENT_SUBMITTED');
        return {submissionId:id,status:statuses.WAITING_VERIFICATION,replayed:false};
      });}catch(error){
        // A lost COMMIT response is ambiguous: never delete proof that may have committed.
        if(created){
          let absent=false;
          try{absent=(await pool.query('SELECT id FROM manual_vc_submissions WHERE id=$1',[created])).rowCount===0;}catch{/* Keep private orphan for reconciliation if DB is unavailable. */}
          if(absent)await storage.remove(created);
        }
        throw error;
      }
    },
    async readProof(cookie:string|null,orderId:string){
      return auth.withSession(cookie,async(db,actor)=>{
        const order=await load(db,orderId);canRead(actor,order);if(actor.memberId!==order.buyer_member_id)requireAdmin(actor);
        const proof=(await db.query<{id:string;storage_key:string;content_type:string;content_hash:Buffer}>('SELECT * FROM manual_vc_submissions WHERE order_id=$1',[orderId])).rows[0];
        if(!proof)throw new ManualPaymentError('NOT_FOUND');
        const bytes=unseal(privateSecret,'proof',proof.id,await storage.read(proof.storage_key));
        if(!sha256(bytes.toString('base64')).equals(proof.content_hash))throw new ManualPaymentError('UNAVAILABLE');
        await audit(db,actor.memberId,'PROOF_VIEWED',orderId,order.bank_account_id);return {bytes,contentType:proof.content_type};
      });
    },
    async decide(cookie:string|null,orderId:string,input:DecisionInput){
      if(!input||!['APPROVED','REJECTED'].includes(input.decision))throw new ManualPaymentError('INVALID_INPUT');
      text(input.reason);idempotencyKey(input.idempotencyKey);
      const value=Object.freeze({...input});
      if(value.decision==='APPROVED'){
        if(!validId(value.bankAccountId)||!validMoney(value.amountIdr)||value.amountIdr==='0')throw new ManualPaymentError('INVALID_INPUT');
        text(value.statementRef,200);text(value.transactionRef,200);
      }else if(value.bankAccountId!==undefined||value.amountIdr!==undefined||value.statementRef!==undefined||value.transactionRef!==undefined)throw new ManualPaymentError('INVALID_INPUT');
      return auth.withSession(cookie,async(db,actor)=>{
        requireAdmin(actor);const order=await load(db,orderId,true);
        const requestHash=sha256(JSON.stringify({actor:actor.memberId,decision:value.decision,reason:value.reason,bank:value.bankAccountId,
          statement:value.statementRef,transaction:value.transactionRef,amount:value.amountIdr}));
        const old=(await db.query<{key_hash:Buffer;request_hash:Buffer}>('SELECT key_hash,request_hash FROM manual_vc_decisions WHERE order_id=$1',[orderId])).rows[0];
        if(old){if(!old.key_hash.equals(sha256(value.idempotencyKey))||!old.request_hash.equals(requestHash))throw new ManualPaymentError('CONFLICT');return {...await view(db,order),replayed:true};}
        if(order.status!=='WAITING_VERIFICATION')throw new ManualPaymentError('CONFLICT');
        const submission=(await db.query<{id:string}>('SELECT id FROM manual_vc_submissions WHERE order_id=$1',[orderId])).rows[0];
        if(!submission)throw new ManualPaymentError('CONFLICT');
        let transactionHash:Buffer|null=null;
        if(value.decision==='APPROVED'){
          if(value.bankAccountId!==order.bank_account_id||value.amountIdr!==order.payable_total_idr)throw new ManualPaymentError('CONFLICT');
          const account=await bank(db,order.bank_account_id);
          transactionHash=privateHash(privateSecret,'bank-mutation',JSON.stringify([account.account_hash.toString('hex'),value.transactionRef!.trim()]));
          // Serialize reuse across orders before the unique constraint; never leak SQL detail.
          await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[`manual-mutation:${transactionHash.toString('hex')}`]);
          if((await db.query('SELECT id FROM manual_vc_decisions WHERE statement_transaction_hash=$1',[transactionHash])).rowCount)throw new ManualPaymentError('CONFLICT');
        }
        const decision=(await db.query<{id:string}>(`INSERT INTO manual_vc_decisions(order_id,submission_id,decision,actor_member_id,key_hash,request_hash,
          statement_transaction_hash,matched_amount_idr,evidence_ciphertext) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
        [orderId,submission.id,value.decision,actor.memberId,sha256(value.idempotencyKey),requestHash,transactionHash,value.amountIdr??null,
          seal(privateSecret,'decision',orderId,Buffer.from(JSON.stringify({reason:value.reason,statementRef:value.statementRef,transactionRef:value.transactionRef})))] )).rows[0];
        const event=value.decision==='APPROVED'?'PAYMENT_APPROVED':'PAYMENT_REJECTED';
        await audit(db,actor.memberId,event,orderId,order.bank_account_id);
        if(transactionHash){
          const capability=Object.freeze({});capabilities.set(capability,{db,decisionId:decision.id,payment:{provider:'manual-bank',eventRef:`manual-decision:${decision.id}`,
            transactionRef:`bank-mutation:${transactionHash.toString('hex')}`,orderId,amountIdr:order.payable_total_idr,currency:'IDR',status:'PAID'}});
          await purchases.confirmPayment(capability,db);
        }
        const state=value.decision==='APPROVED'?'PAID':'REJECTED';
        await db.query('UPDATE manual_vc_orders SET status=$2 WHERE order_id=$1',[orderId,state]);
        await notifier.enqueue(db,orderId,order.buyer_member_id,event);
        if(state==='PAID')await notifier.enqueue(db,orderId,order.buyer_member_id,'VOUCHERS_ISSUED');
        return {...await view(db,{...order,status:state}),replayed:false};
      });
    },
  };
}
