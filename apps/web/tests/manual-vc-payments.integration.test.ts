import assert from "node:assert/strict";
import { randomBytes,randomUUID } from "node:crypto";
import { readFile,readdir,mkdtemp,rm } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import pg from "pg";
import { createLoginService,provisionLoginCredential } from "../lib/auth/service.ts";
import { SESSION_COOKIE } from "../lib/auth/primitives.ts";
import { createVerificationService } from "../lib/verification/service.ts";
import { testPolicy } from "./helpers/verification.ts";
import { createVoucherPurchaseService } from "../lib/vouchers/purchases.ts";
import { createManualBankService,type BankInput,type DecisionInput } from "../lib/payments/manual-bank.ts";
import { createPrivateProofStorage } from "../lib/payments/proof-storage.ts";
import { createTransactionNotifier,type NoticeMessage } from "../lib/payments/notifications.ts";
import { ManualPaymentError,seal } from "../lib/payments/private-data.ts";
import { handleManualPayment } from "../lib/payments/http.ts";

const url=process.env.HEPIPRO_TEST_DB_URL;
const migrations=process.env.HEPIPRO_MIGRATIONS_DIR??path.resolve(import.meta.dirname,'../../../db/migrations');
const reject=(code:string)=>(e:unknown)=>e instanceof ManualPaymentError&&e.code===code;
test('manual bank VC payments: real sessions, audited approval, atomic issuance and notification retry',{
  skip:!url,timeout:120_000,
},async(t)=>{
  const admin=new pg.Client({connectionString:url});await admin.connect();let schema:string|undefined;let pool:pg.Pool|undefined;
  const directory=await mkdtemp('/tmp/hepipro-manual-proof-it-');
  try{
    assert.equal((await admin.query('SELECT current_database() AS name')).rows[0].name,'hepipro_p02a_test');
    schema=`manual_vc_${process.pid}_${randomBytes(4).toString('hex')}`;
    await admin.query(`CREATE SCHEMA ${schema}`);await admin.query(`SET search_path TO ${schema}`);
    for(const file of (await readdir(migrations)).filter(f=>f.endsWith('.up.sql')).sort())await admin.query(await readFile(path.join(migrations,file),'utf8'));
    const up=await readFile(path.join(migrations,'0012_manual_vc_payments.up.sql'),'utf8');
    const down=await readFile(path.join(migrations,'0012_manual_vc_payments.down.sql'),'utf8');
    await t.test('empty migration rollback preserves purchase core and restores cleanly',async()=>{
      await admin.query(down);assert.equal((await admin.query("SELECT to_regclass('manual_vc_orders') AS name")).rows[0].name,null);
      assert.ok((await admin.query("SELECT to_regclass('payments') AS name")).rows[0].name);await admin.query(up);
    });
    pool=new pg.Pool({connectionString:url,max:2,options:`-c search_path=${schema}`,statement_timeout:15_000});const db=pool;
    const otpMessages:{code:string;challengeId:string}[]=[];
    const otp=createVerificationService({pool:db,purpose:'login_mfa',policy:testPolicy,otpSecret:randomBytes(48).toString('hex'),
      fingerprintSecret:randomBytes(48).toString('hex'),email:{async send(m){otpMessages.push(m);}},
      whatsapp:{async send(){throw new Error('Unavailable test WA');}},adminAuth:{secret:'',issuer:'manual-test'}});
    const auth=createLoginService({pool:db,secret:randomBytes(48).toString('hex'),rateSecret:randomBytes(48).toString('hex'),issuer:'isolated-manual-test',otp,
      policy:{sessionSeconds:3600,pendingSeconds:300,freshMfaSeconds:300,windowSeconds:900,accountLimit:100,globalLimit:100,passwordMinLength:15}});
    const actors:Record<string,{id:string;cookie:string}>={};const password='synthetic-manual-payment-password';
    for(const role of ['buyer','other','superadmin']){
      const id=(await admin.query("INSERT INTO members(status) VALUES('Aktif') RETURNING id")).rows[0].id as string;
      const email=`manual-${id}@example.test`;await provisionLoginCredential(db,{memberId:id,email,password,enabled:true,contactVerificationRef:'synthetic-contact'},15);
      if(role==='superadmin')await admin.query('INSERT INTO verification_superadmins(member_id,enabled) VALUES($1,true)',[id]);
      const login=await auth.login({email,password},null);let cookie=`${SESSION_COOKIE}=${login.cookie.value}`;
      if(role==='superadmin'){
        const challenge=await auth.sendMfa(cookie);const code=otpMessages.find(m=>m.challengeId===challenge.challengeId)!.code;
        cookie=`${SESSION_COOKIE}=${(await auth.verifyMfa(cookie,{...challenge,code,rememberDevice:false})).cookie.value}`;
      }
      actors[role]={id,cookie};
    }
    const buyer=actors.buyer,other=actors.other,sa=actors.superadmin;
    const codeSecret=randomBytes(48).toString('hex'),secret=randomBytes(48).toString('hex');
    let emailAvailable=false;const accepted:NoticeMessage[]=[];
    const notifier=createTransactionNotifier({pool:db,secret,email:{async send(message){
      if(!emailAvailable)throw new Error('private SMTP provider details must not be stored');accepted.push(message);
    }}});
    const storage=createPrivateProofStorage(directory);const service=createManualBankService({pool:db,auth,codeSecret,privateSecret:secret,storage,notifier});
    const purchases=createVoucherPurchaseService({pool:db,auth,codeSecret});
    const group=await purchases.configureGroup(sa.cookie,{code:'TEST-ONLY',buyerRole:'Member',valueGroupRef:'test-only',minimumVouchers:1,voucherQuantity:2,
      grossTotalIdr:'200000',rebateIdr:'10000',enabled:true,reason:'Synthetic price vectors only'});
    const bankInput:BankInput={code:'TEST-BANK',bankCode:'TEST',bankName:'Synthetic Bank',accountNumber:'000111222',holderName:'Synthetic Company',enabled:true,reason:'Test data only'};
    let bankId:string;let sequence=0;
    const image=Buffer.from([137,80,78,71,13,10,26,10,0,1,2,3]);
    const create=async(key=`manual-order-${++sequence}`,selectedBank=bankId)=>service.createOrder(buyer.cookie,{groupId:group.id,bankAccountId:selectedBank,idempotencyKey:key});
    const submit=async(orderId:string,key=`manual-submit-${++sequence}`)=>service.submitProof(buyer.cookie,orderId,{bytes:image,contentType:'image/png',idempotencyKey:key});
    const approval=(transactionRef=`test-mutation-${++sequence}`):DecisionInput=>({decision:'APPROVED',reason:'Synthetic bank statement matched',idempotencyKey:`manual-decision-${++sequence}`,
      bankAccountId:bankId,statementRef:'synthetic-bank-statement',transactionRef,amountIdr:'190000'});
    const count=async(table:string)=>(await admin.query(`SELECT count(*) AS n FROM ${table}`)).rows[0].n as string;
    await t.test('only Superadmin with fresh MFA manages bank accounts; encrypted audit does not contain account numbers',async()=>{
      assert.deepEqual(await service.listBanks(buyer.cookie),[]);
      assert.deepEqual(await service.listManagedBanks(sa.cookie),[]);
      await assert.rejects(service.configureBank(buyer.cookie,bankInput),reject('FORBIDDEN'));
      await assert.rejects(service.configureBank(null,bankInput));
      bankId=(await service.configureBank(sa.cookie,bankInput)).bankAccountId;
      const row=(await admin.query('SELECT details_ciphertext FROM company_bank_accounts WHERE id=$1',[bankId])).rows[0];
      assert.equal(row.details_ciphertext.includes(Buffer.from(bankInput.accountNumber)),false);
      assert.equal((await service.listBanks(buyer.cookie))[0].accountNumber,bankInput.accountNumber);
    });
    let firstOrder:string;
    await t.test('buyer sees correct account, order number and server amount; order retry creates one notification',async()=>{
      const order=await create('manual-first-order');firstOrder=order.orderId;
      assert.equal(order.amountIdr,'190000');assert.equal(order.status,'Menunggu Pembayaran');assert.equal(order.bank.id,bankId);
      assert.equal((await create('manual-first-order')).orderId,firstOrder);assert.equal(await count('transaction_notifications'),'1');
      await assert.rejects(service.getOrder(other.cookie,firstOrder),reject('NOT_FOUND'));assert.equal(await count('vouchers'),'0');
    });
    await t.test('concurrent buyer confirmation is idempotent; upload is private and cannot prove payment',async()=>{
      const key='manual-first-proof';const result=await Promise.all([submit(firstOrder,key),submit(firstOrder,key)]);
      assert.equal(result[0].submissionId,result[1].submissionId);assert.equal(result.filter(r=>r.replayed).length,1);
      assert.equal((await readdir(directory)).length,1);assert.equal(await count('payments'),'0');assert.equal(await count('vouchers'),'0');
      assert.equal((await service.getOrder(buyer.cookie,firstOrder)).status,'Menunggu Verifikasi');
      await assert.rejects(service.submitProof(other.cookie,firstOrder,{bytes:image,contentType:'image/png',idempotencyKey:key}),reject('NOT_FOUND'));
      await assert.rejects(submit(firstOrder,'different-proof-key'),reject('CONFLICT'));
      const stored=await readFile(path.join(directory,result[0].submissionId+'.bin'));assert.equal(stored.includes(image),false);
      assert.deepEqual((await service.readProof(sa.cookie,firstOrder)).bytes,image);
      await assert.rejects(service.readProof(other.cookie,firstOrder),reject('NOT_FOUND'));
    });
    await t.test('approval requires real Superadmin session, fresh MFA, bank mutation reference and exact amount/account',async()=>{
      await assert.rejects(service.decide(buyer.cookie,firstOrder,approval()),reject('FORBIDDEN'));
      await assert.rejects(service.decide(sa.cookie,firstOrder,{decision:'APPROVED',reason:'Upload alone is insufficient',idempotencyKey:'manual-no-mutation'}),reject('INVALID_INPUT'));
      await assert.rejects(service.decide(sa.cookie,firstOrder,{...approval(),amountIdr:'1'}),reject('CONFLICT'));
      await assert.rejects(service.decide(sa.cookie,firstOrder,{...approval(),bankAccountId:'99999'}),reject('CONFLICT'));
      const sid=sa.cookie.split('=')[1].split('.')[0];await admin.query("UPDATE auth_sessions SET mfa_verified_at=clock_timestamp()-interval '10 minutes' WHERE id=$1",[sid]);
      await assert.rejects(service.decide(sa.cookie,firstOrder,approval()),reject('MFA_REQUIRED'));
      await admin.query('UPDATE auth_sessions SET mfa_verified_at=clock_timestamp() WHERE id=$1',[sid]);
      assert.equal(await count('manual_vc_decisions'),'0');assert.equal(await count('payments'),'0');
    });
    let firstApproval:DecisionInput;
    await t.test('audited bank approval settles existing order and issues exactly the configured VC count',async()=>{
      firstApproval=approval('synthetic-first-bank-mutation');const result=await service.decide(sa.cookie,firstOrder,firstApproval);
      assert.equal(result.status,'Lunas');assert.equal(result.replayed,false);assert.equal(await count('payments'),'1');
      assert.equal(await count('vouchers'),'2');assert.equal((await purchases.wallet(buyer.cookie)).available,'2');
      assert.equal((await admin.query("SELECT count(*) AS n FROM manual_vc_audit WHERE event='PAYMENT_APPROVED' AND order_id=$1",[firstOrder])).rows[0].n,'1');
      assert.equal(await count('transaction_notifications'),'4');assert.equal(await count('commission_allocations'),'0');
      assert.equal((await service.decide(sa.cookie,firstOrder,firstApproval)).replayed,true);assert.equal(await count('vouchers'),'2');
    });
    await t.test('concurrent approvals and matching retries issue once; reused bank mutation cannot pay another order',async()=>{
      const order=await create();await submit(order.orderId);const decision=approval();
      const results=await Promise.all([service.decide(sa.cookie,order.orderId,decision),service.decide(sa.cookie,order.orderId,decision)]);
      assert.equal(results.filter(r=>!r.replayed).length,1);
      assert.equal((await admin.query('SELECT count(*) AS n FROM voucher_purchase_issuances WHERE order_id=$1',[order.orderId])).rows[0].n,'2');
      const duplicate=await create();await submit(duplicate.orderId);
      await assert.rejects(service.decide(sa.cookie,duplicate.orderId,approval(firstApproval.transactionRef)),reject('CONFLICT'));
      assert.equal((await service.getOrder(buyer.cookie,duplicate.orderId)).status,'Menunggu Verifikasi');
    });
    await t.test('rejection records reason/audit and notification without issuing or settling; conflicting decision denied',async()=>{
      const order=await create();await submit(order.orderId);const input:DecisionInput={decision:'REJECTED',reason:'Synthetic mutation not found',idempotencyKey:'manual-reject-key'};
      const result=await service.decide(sa.cookie,order.orderId,input);assert.equal(result.status,'Ditolak');assert.equal(result.decision!.reason,input.reason);
      assert.equal((await service.decide(sa.cookie,order.orderId,input)).replayed,true);
      assert.equal((await admin.query('SELECT count(*) AS n FROM payments WHERE order_id=$1',[order.orderId])).rows[0].n,'0');
      await assert.rejects(service.decide(sa.cookie,order.orderId,approval()),reject('CONFLICT'));
    });
    await t.test('issuance/notification failure rolls back approval, payment, VC and audit together; retry succeeds',async()=>{
      const order=await create();await submit(order.orderId);const decision=approval();
      const tables=['manual_vc_decisions','payments','vouchers','voucher_ownerships','manual_vc_audit','transaction_notifications'];
      const snapshot=async()=>{const values:string[]=[];for(const name of tables)values.push(await count(name));return values;};const before=await snapshot();
      await admin.query(`CREATE FUNCTION fail_notice() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN IF NEW.event='VOUCHERS_ISSUED' THEN RAISE EXCEPTION 'synthetic retry'; END IF; RETURN NEW; END$$;
        CREATE TRIGGER fail_notice BEFORE INSERT ON transaction_notifications FOR EACH ROW EXECUTE FUNCTION fail_notice()`);
      await assert.rejects(service.decide(sa.cookie,order.orderId,decision));assert.deepEqual(await snapshot(),before);
      assert.equal((await service.getOrder(buyer.cookie,order.orderId)).status,'Menunggu Verifikasi');
      await admin.query('DROP TRIGGER fail_notice ON transaction_notifications; DROP FUNCTION fail_notice()');
      assert.equal((await service.decide(sa.cookie,order.orderId,decision)).status,'Lunas');
    });
    await t.test('failed submission removes only its uncommitted private file and preserves unpaid order',async()=>{
      const order=await create();const before=(await readdir(directory)).sort();
      await admin.query(`CREATE FUNCTION fail_proof_audit() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN IF NEW.event='PROOF_SUBMITTED' THEN RAISE EXCEPTION 'synthetic audit failure'; END IF; RETURN NEW; END$$;
        CREATE TRIGGER fail_proof_audit BEFORE INSERT ON manual_vc_audit FOR EACH ROW EXECUTE FUNCTION fail_proof_audit()`);
      await assert.rejects(submit(order.orderId));assert.deepEqual((await readdir(directory)).sort(),before);
      assert.equal((await service.getOrder(buyer.cookie,order.orderId)).status,'Menunggu Pembayaran');
      await admin.query('DROP TRIGGER fail_proof_audit ON manual_vc_audit; DROP FUNCTION fail_proof_audit()');await submit(order.orderId);
    });
    await t.test('SMTP failure queues retry, never marks sent and never stores provider diagnostics',async()=>{
      const result=await notifier.dispatch(50);assert.ok(result.retried>0);assert.equal(result.sent,0);assert.equal(accepted.length,0);
      const rows=(await admin.query('SELECT state,last_error_code FROM transaction_notifications')).rows;
      assert.ok(rows.every(r=>r.state==='PENDING'&&r.last_error_code==='DELIVERY_UNAVAILABLE'));
    });
    await t.test('concurrent retry workers claim separate notices, use stable message IDs and mark only accepted mail sent',async()=>{
      await admin.query('UPDATE transaction_notifications SET next_attempt_at=clock_timestamp()');emailAvailable=true;
      const results=await Promise.all([notifier.dispatch(50),notifier.dispatch(50)]);assert.ok(results.reduce((s,r)=>s+r.sent,0)>0);
      assert.equal(new Set(accepted.map(m=>m.messageId)).size,accepted.length);
      assert.ok(accepted.every(m=>m.destination===`manual-${buyer.id}@example.test`));
      assert.equal((await admin.query("SELECT count(*) AS n FROM transaction_notifications WHERE state<>'SENT'")).rows[0].n,'0');
      assert.ok(accepted.every(m=>!m.text.includes(bankInput.accountNumber)&&!m.text.includes('synthetic-first-bank-mutation')));
    });
    await t.test('expired delivery lease can be reclaimed; WhatsApp remains unavailable and pending for retry',async()=>{
      const order=await create();const row=(await admin.query('SELECT id FROM transaction_notifications WHERE order_id=$1',[order.orderId])).rows[0];
      await admin.query("UPDATE transaction_notifications SET state='SENDING',lease_token=$2,lease_expires_at=clock_timestamp()-interval '1 second' WHERE id=$1",[row.id,randomUUID()]);
      assert.equal((await notifier.dispatch()).sent,1);
      const id=randomUUID();await admin.query(`INSERT INTO transaction_notifications(id,order_id,event,channel,recipient_ciphertext)
        VALUES($1,$2,'ORDER_CREATED','WHATSAPP',$3)`,[id,order.orderId,seal(secret,'notice',id,Buffer.from('synthetic-wa-target'))]);
      const retry=await notifier.dispatch();assert.equal(retry.sent,0);assert.equal(retry.retried,1);
    });
    await t.test('bank changes preserve old order snapshot; disabled/retired versions cannot receive new orders',async()=>{
      const original=await create();const next=await service.configureBank(sa.cookie,{...bankInput,accountNumber:'000333444'});
      assert.equal((await service.getOrder(buyer.cookie,original.orderId)).bank.accountNumber,bankInput.accountNumber);
      await assert.rejects(create(),reject('CONFLICT'));bankId=next.bankAccountId;assert.equal((await create()).bank.id,bankId);
      const disabled=await service.configureBank(sa.cookie,{...bankInput,enabled:false});
      assert.deepEqual(await service.listBanks(buyer.cookie),[]);
      const managed=await service.listManagedBanks(sa.cookie);
      assert.equal(managed.length,1);assert.equal(managed[0].id,disabled.bankAccountId);assert.equal(managed[0].enabled,false);
      assert.equal(managed[0].code,bankInput.code);
      const ordersBefore=await count('orders');
      await assert.rejects(create(undefined,disabled.bankAccountId),reject('CONFLICT'));
      assert.equal(await count('orders'),ordersBefore);
      assert.equal((await service.getOrder(buyer.cookie,original.orderId)).bank.accountNumber,bankInput.accountNumber);
      assert.equal((await admin.query("SELECT count(*) AS n FROM manual_vc_audit WHERE event='BANK_CONFIGURED' AND bank_account_id=$1",[disabled.bankAccountId])).rows[0].n,'1');
      bankId=(await service.configureBank(sa.cookie,bankInput)).bankAccountId;
      assert.equal((await service.listBanks(buyer.cookie))[0].id,bankId);
      const duplicate=await create();await submit(duplicate.orderId);
      await assert.rejects(service.decide(sa.cookie,duplicate.orderId,approval(firstApproval.transactionRef)),reject('CONFLICT'));
    });
    await t.test('management listing requires fresh Superadmin MFA; HTTP never exposes disabled accounts to buyers',async()=>{
      const runtime=()=>({auth,origin:'https://hepipro.test',service,notifier});
      const request=(cookie:string)=>new Request('https://hepipro.test/v1/company-bank-accounts/manage',{headers:{cookie}});
      const allowed=await handleManualPayment(request(sa.cookie),'bank-management',undefined,runtime);
      assert.equal(allowed.status,200);assert.equal(allowed.headers.get('cache-control'),'no-store');
      const rows=await allowed.json();assert.equal(rows.length,1);assert.equal(rows[0].code,bankInput.code);
      assert.equal((await handleManualPayment(request(buyer.cookie),'bank-management',undefined,runtime)).status,403);
      assert.equal((await handleManualPayment(request('forged'),'bank-management',undefined,runtime)).status,401);
      const sid=sa.cookie.split('=')[1].split('.')[0];
      await admin.query("UPDATE auth_sessions SET mfa_verified_at=clock_timestamp()-interval '10 minutes' WHERE id=$1",[sid]);
      await assert.rejects(service.listManagedBanks(sa.cookie),reject('MFA_REQUIRED'));
      await assert.rejects(service.configureBank(sa.cookie,bankInput),reject('MFA_REQUIRED'));
      await admin.query('UPDATE auth_sessions SET mfa_verified_at=clock_timestamp() WHERE id=$1',[sid]);
    });
    await t.test('authenticated HTTP exposes protected order/proof with no-store, attachment and ownership checks',async()=>{
      const runtime=()=>({auth,origin:'https://hepipro.test',service,notifier});
      const response=await handleManualPayment(new Request('https://hepipro.test/proof',{headers:{cookie:buyer.cookie}}),'proof',firstOrder,runtime);
      assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');assert.equal(response.headers.get('x-content-type-options'),'nosniff');
      assert.ok(response.headers.get('content-disposition')!.startsWith('attachment'));assert.deepEqual(Buffer.from(await response.arrayBuffer()),image);
      assert.equal((await handleManualPayment(new Request('https://hepipro.test/order',{headers:{cookie:other.cookie}}),'order',firstOrder,runtime)).status,404);
      const body={decision:'APPROVED',verified:true};const request=new Request('https://hepipro.test/decide',{method:'POST',headers:{cookie:sa.cookie,origin:'https://hepipro.test','content-type':'application/json'},body:JSON.stringify(body)});
      assert.equal((await handleManualPayment(request,'decision',firstOrder,runtime)).status,400);
    });
    await t.test('decision, proof and audit history cannot be edited; unpaid activation and destructive rollback fail',async()=>{
      const order=await create();await assert.rejects(admin.query("UPDATE manual_vc_orders SET status='PAID' WHERE order_id=$1",[order.orderId]));
      await assert.rejects(admin.query('DELETE FROM manual_vc_decisions'));await assert.rejects(admin.query('DELETE FROM manual_vc_audit'));
      await assert.rejects(admin.query("UPDATE company_bank_accounts SET enabled=false"));
      await assert.rejects(admin.query(down));await admin.query('ROLLBACK');
      await auth.logout(sa.cookie);await assert.rejects(service.configureBank(sa.cookie,bankInput));
    });
  }finally{
    if(pool)await pool.end();if(schema){await admin.query('ROLLBACK');await admin.query('SET search_path TO public');await admin.query(`DROP SCHEMA ${schema} CASCADE`);}await admin.end();
    await rm(directory,{recursive:true,force:true});
  }
});
