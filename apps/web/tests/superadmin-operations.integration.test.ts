import assert from 'node:assert/strict';
import { createHash,randomBytes } from 'node:crypto';
import { readFile,readdir,mkdtemp,rm } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import pg from 'pg';
import { createLoginService,provisionLoginCredential } from '../lib/auth/service.ts';
import { SESSION_COOKIE } from '../lib/auth/primitives.ts';
import { createVerificationService } from '../lib/verification/service.ts';
import { testPolicy,verificationFixture,registerVerifiedForTest } from './helpers/verification.ts';
import { testRecipient } from './helpers/shipping-recipient.ts';
import { testVoucherAuthorization } from './helpers/member-authorization.ts';
import { recordConsent } from '../lib/registration/consent.ts';
import { createVoucherPurchaseService } from '../lib/vouchers/purchases.ts';
import { createManualBankService } from '../lib/payments/manual-bank.ts';
import { createPrivateProofStorage } from '../lib/payments/proof-storage.ts';
import { createTransactionNotifier,type NoticeMessage } from '../lib/payments/notifications.ts';
import { createRegistrationConfiguration } from '../lib/registration/configuration.ts';
import { createSuperadminOperations } from '../lib/superadmin/service.ts';
import { createVoucherGrantService } from '../lib/registration/voucher-grants.ts';
import { withVoucherGrantUse } from '../lib/registration/voucher-authorization.ts';
import { createRegistrationFlow } from '../lib/registration/flow.ts';
import { transferVouchers } from '../lib/vouchers/transfers.ts';
import { handleSuperadmin } from '../lib/superadmin/http.ts';
import { testSuperadminBrowser } from './helpers/superadmin-browser.ts';
const url=process.env.HEPIPRO_TEST_DB_URL;
test('Superadmin operations: real sessions, audited configuration, payment and shipping', {skip:!url,timeout:240000},async t=>{
 const admin=new pg.Client({connectionString:url});await admin.connect();let schema:string|undefined;let pool:pg.Pool|undefined;
 const directory=await mkdtemp('/tmp/hepipro-ops-proof-');
 try{
 assert.equal((await admin.query('SELECT current_database() AS db')).rows[0].db,'hepipro_p02a_test');
 schema=`superadmin_ops_${process.pid}_${randomBytes(4).toString('hex')}`;await admin.query(`CREATE SCHEMA ${schema}`);await admin.query(`SET search_path TO ${schema}`);
 const migrations=path.resolve(import.meta.dirname,'../../../db/migrations');
 for(const file of (await readdir(migrations)).filter(f=>f.endsWith('.up.sql')).sort())await admin.query(await readFile(path.join(migrations,file),'utf8'));
 await admin.query(await readFile(path.join(migrations,'0032_direct_commission_activation.down.sql'),'utf8'));
 await admin.query(await readFile(path.join(migrations,'0019_commission_plan_dashboard.down.sql'),'utf8'));
 await admin.query(await readFile(path.join(migrations,'0018_eligible_product_sales.down.sql'),'utf8'));
 await admin.query(await readFile(path.join(migrations,'0017_commission_engine.down.sql'),'utf8'));
 await admin.query(await readFile(path.join(migrations,'0016_member_status_control.down.sql'),'utf8'));
 await admin.query(await readFile(path.join(migrations,'0015_superadmin_operations.down.sql'),'utf8'));
 assert.ok((await admin.query("SELECT to_regclass('orders') AS name")).rows[0].name);
 await admin.query(await readFile(path.join(migrations,'0015_superadmin_operations.up.sql'),'utf8'));
 await admin.query(await readFile(path.join(migrations,'0016_member_status_control.up.sql'),'utf8'));
 await admin.query(await readFile(path.join(migrations,'0017_commission_engine.up.sql'),'utf8'));
 await admin.query(await readFile(path.join(migrations,'0018_eligible_product_sales.up.sql'),'utf8'));
 await admin.query(await readFile(path.join(migrations,'0019_commission_plan_dashboard.up.sql'),'utf8'));
 await admin.query(await readFile(path.join(migrations,'0032_direct_commission_activation.up.sql'),'utf8'));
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
    const buyer=actors.buyer,sa=actors.superadmin;
    const codeSecret=randomBytes(48).toString('hex'),secret=randomBytes(48).toString('hex');
    const emailAvailable=false;const accepted:NoticeMessage[]=[];
    const notifier=createTransactionNotifier({pool:db,secret,email:{async send(message){
      if(!emailAvailable)throw new Error('private SMTP provider details must not be stored');accepted.push(message);
    }}});
    const storage=createPrivateProofStorage(directory);const service=createManualBankService({pool:db,auth,codeSecret,privateSecret:secret,storage,notifier});
    const purchases=createVoucherPurchaseService({pool:db,auth,codeSecret});

 const registration=verificationFixture(db);const config=createRegistrationConfiguration(db,auth);
 const ops=createSuperadminOperations({pool:db,auth,purchases,configuration:config,verification:registration.service});
 const runtime=()=>({service:ops,origin:'https://hepipro.test'});
 const call=(body?:unknown,cookie:string|null=sa.cookie,origin='https://hepipro.test')=>handleSuperadmin(new Request('https://hepipro.test/v1/superadmin-operations',{method:body===undefined?'GET':'POST',headers:{...(cookie?{cookie}:{}),origin,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)}),runtime);
 const packageInput={action:'package',id:null,kind:'REGISTRATION',code:'OPS-TEST',name:'Synthetic ops product',enabled:true};
 let packageId!:string,groupId!:string,bankId!:string,orderId!:string,shippingId!:string;
 const count=async(table:string)=>(await admin.query(`SELECT count(*)::text AS n FROM ${table}`)).rows[0].n;
 await t.test('real Superadmin and fresh MFA required; invalid status/sponsor/role mutation denied',async()=>{
  assert.equal((await call(undefined,null)).status,401);assert.equal((await call(undefined,`${SESSION_COOKIE}=forged`)).status,401);
  assert.equal((await call(undefined,buyer.cookie)).status,403);assert.equal((await call(packageInput,buyer.cookie)).status,403);
  assert.equal((await call(packageInput,sa.cookie,'https://attacker.test')).status,403);
  assert.equal((await call({action:'memberStatus',memberId:buyer.id,status:'Aktif',reason:'forged transition'})).status,400);
  const normal=await ops.read(sa.cookie);assert.equal(normal.membersSummary.total,'3');assert.equal(normal.voucherSummary.total,'0');assert.equal(normal.orderSummary.total,'0');
 });
 await t.test('package and mapping use audit, configured groups and immutable group versions',async()=>{
  const response=await call(packageInput);assert.equal(response.status,200);packageId=(await response.json()).id;
  const created=(await admin.query("SELECT reason,actor_member_id,after_snapshot FROM superadmin_operations_audit WHERE entity_type='PACKAGE' AND entity_id=$1",[packageId])).rows[0];
  assert.equal(created.reason,'Paket dibuat melalui Superadmin');assert.equal(created.actor_member_id,sa.id);assert.equal(created.after_snapshot.name,packageInput.name);
  assert.equal((await call({...packageInput,id:packageId,name:'Updated fixture product'})).status,200);
  const updated=(await admin.query("SELECT reason,before_snapshot,after_snapshot FROM superadmin_operations_audit WHERE entity_type='PACKAGE' AND entity_id=$1 AND action='PACKAGE_UPDATED'",[packageId])).rows[0];
  assert.equal(updated.reason,'Paket diperbarui melalui Superadmin');assert.equal(updated.before_snapshot.name,packageInput.name);assert.equal(updated.after_snapshot.name,'Updated fixture product');
  await ops.write(sa.cookie,{action:'pinType',code:'test-equivalence',name:'Synthetic test PIN',valueIdr:'1000',enabled:true,reason:'Isolated test fixture'});
  await ops.write(sa.cookie,{action:'packageSpec',packageId,skuRef:'synthetic-ops-product',contents:'Isolated test product',valueIdr:'1000',productType:'PHYSICAL',reason:'Isolated test fixture'});
  const input={action:'group',code:'OPS-TEST',buyerRole:'Member',valueGroupRef:'test-equivalence',minimumVouchers:1,voucherQuantity:4,grossTotalIdr:'1200',rebateIdr:'0',enabled:true,reason:'Synthetic price fixture only'};
  const group=await call(input);assert.equal(group.status,200);groupId=(await group.json()).id;
  assert.equal((await call({action:'mapping',packageId,groupId,enabled:true,reason:'Synthetic matching value'})).status,200);
  assert.equal((await ops.read(sa.cookie)).mappings[0].value_group_ref,'test-equivalence');
  const before=await count('packages');
  await admin.query("CREATE FUNCTION fail_operations_audit() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'isolated audit failure';END$$;CREATE TRIGGER fail_ops_audit BEFORE INSERT ON superadmin_operations_audit FOR EACH ROW EXECUTE FUNCTION fail_operations_audit()");
  try{await assert.rejects(ops.write(sa.cookie,{...packageInput,code:'OPS-ROLLBACK'}));assert.equal(await count('packages'),before);}
  finally{await admin.query('DROP TRIGGER fail_ops_audit ON superadmin_operations_audit;DROP FUNCTION fail_operations_audit()');}
  await assert.rejects(admin.query('DELETE FROM superadmin_operations_audit'));
  await assert.rejects(admin.query(await readFile(path.join(migrations,'0015_superadmin_operations.down.sql'),'utf8')));await admin.query('ROLLBACK');
 });
 const image=Buffer.from([137,80,78,71,13,10,26,10,0,1,2,3]);
 await t.test('payment remains unverified until real authorized manual service approval; one wallet issuance',async()=>{
  bankId=(await service.configureBank(sa.cookie,{code:'OPS-BANK',bankCode:'TEST',bankName:'Synthetic test bank',accountNumber:'000111222',holderName:'Synthetic company',enabled:true,reason:'Isolated bank fixture'})).bankAccountId;
  orderId=(await service.createOrder(buyer.cookie,{groupId,bankAccountId:bankId,idempotencyKey:'ops-fixture-order'})).orderId;
  await service.submitProof(buyer.cookie,orderId,{bytes:image,contentType:'image/png',idempotencyKey:'ops-fixture-proof'});
  assert.equal((await ops.read(sa.cookie)).orderSummary.verification,'1');assert.equal((await purchases.wallet(buyer.cookie)).available,'0');
  const decision={decision:'APPROVED' as const,reason:'Synthetic statement matched in isolated test',idempotencyKey:'ops-fixture-approval',bankAccountId:bankId,statementRef:'synthetic-statement',transactionRef:'synthetic-transaction-1',amountIdr:'1200'};
  await assert.rejects(service.decide(buyer.cookie,orderId,decision));
  const approval=await Promise.all([service.decide(sa.cookie,orderId,decision),service.decide(sa.cookie,orderId,decision)]);assert.equal(approval.filter(x=>x.replayed).length,1);
  assert.equal((await purchases.wallet(buyer.cookie)).available,'4');assert.equal(await count('voucher_purchase_issuances'),'4');
  await purchases.configureGroup(sa.cookie,{code:'OPS-TEST',buyerRole:'Member',valueGroupRef:'test-equivalence',minimumVouchers:1,voucherQuantity:4,grossTotalIdr:'1500',rebateIdr:'100',enabled:true,reason:'Synthetic changed price'});
  assert.equal((await service.getOrder(sa.cookie,orderId)).amountIdr,'1200');
 });
 let sequence=0;
 async function shipment(){
  const issued=(await purchases.wallet(buyer.cookie,{limit:100})).vouchers.find(v=>v.status==='Available')!;
  const subject=`ops-shipping-${++sequence}`;const consent=await recordConsent(db,{verifiedSubjectRef:subject,consentVersion:'test-only',accepted:true});
  const r=await registerVerifiedForTest(db,{sponsorCode:(await admin.query('SELECT member_code FROM members WHERE id=$1',[buyer.id])).rows[0].member_code,packageCode:'OPS-TEST',voucherCode:issued.code!,verifiedSubjectRef:subject,consentRecordId:consent.consentRecordId,requiredConsentVersion:'test-only',voucherAuthorization:testVoucherAuthorization(buyer.id),recipient:testRecipient,idempotencyKey:subject});
  return (await admin.query('SELECT order_id FROM registrations WHERE id=$1',[r.registrationId])).rows[0].order_id as string;
 }
 await t.test('shipping follows FIX sequence, optimistic retry, carrier/receipt and immutable audit',async()=>{
  shippingId=await shipment();
  const input={action:'shipment',orderId:shippingId,expectedStatus:'Menunggu Proses',status:'Diproses',courier:'',trackingNumber:'',reason:'Synthetic processing'};
  await assert.rejects(ops.write(buyer.cookie,input));
  assert.equal((await call({...input,status:'Dikirim'})).status,400);
  const results=await Promise.all([ops.write(sa.cookie,input),ops.write(sa.cookie,input)]);assert.equal(results.filter(r=>'replayed' in r&&r.replayed).length,1);
  assert.equal((await call({...input,expectedStatus:'Diproses',status:'Dikirim'})).status,400);
  assert.equal((await call({...input,expectedStatus:'Diproses',status:'Dikirim',courier:'Test courier',trackingNumber:'TEST-001'})).status,200);
  assert.equal((await call({...input,expectedStatus:'Dikirim',status:'Selesai',courier:'Test courier',trackingNumber:'TEST-001'})).status,200);
  assert.equal((await ops.read(sa.cookie)).shipments.length,0);
  assert.equal((await admin.query('SELECT count(*)::text AS n FROM shipment_status_history WHERE order_id=$1',[shippingId])).rows[0].n,'4');
  shippingId=await shipment();
 });
 const manualProcess=await registration.service.createProcess({email:'ops-review@example.test',subjectRef:'ops-manual',ip:'127.0.0.1'});
 const pending=await registration.service.requestManual(manualProcess,{channel:'email',reason:'Synthetic OTP unavailable',evidenceRef:'protected:test-contact-proof',ip:'127.0.0.1'});
 await t.test('manual bridge uses real session and existing proof/audit, never attests payment or sponsor',async()=>{
  const input={action:'manual',requestId:pending.requestId,decision:'Approved',reason:'Synthetic reviewed contact',evidenceRef:'protected:test-reviewed-contact'};
  await assert.rejects(ops.write(buyer.cookie,input));
  assert.equal((await call(input)).status,200);
  assert.equal((await admin.query('SELECT count(*)::text AS n FROM candidate_verification_proofs WHERE manual_request_id=$1',[pending.requestId])).rows[0].n,'1');
  assert.notEqual((await call(input)).status,200);
  assert.equal((await admin.query("SELECT count(*)::text AS n FROM verification_audit WHERE manual_request_id=$1 AND event='MANUAL_APPROVED'",[pending.requestId])).rows[0].n,'1');
 });

 // Nonempty history fixture only: these are schema preservation vectors, not
 // a Commission Engine, an approved bonus or production data.
 const historical=(await admin.query('SELECT id,member_id,order_id FROM registrations ORDER BY id DESC LIMIT 1')).rows[0];
 await admin.query(`INSERT INTO hsu_matrix_positions(owner_member_id,root_member_id,member_id,registration_id,depth) VALUES($1,$2,$2,$3,0)`,[buyer.id,historical.member_id,historical.id]);
 const fixtureConfig=(await admin.query('INSERT INTO registration_commission_configs(package_id,version,hs_first5_idr,hs_6plus_idr) VALUES($1,1,1,1) RETURNING id',[packageId])).rows[0].id;
 await admin.query(`INSERT INTO commission_allocations(order_id,order_item_id,beneficiary_member_id,commission_kind,amount_idr,registration_config_id)
  SELECT $1,id,$2,'HS',1,$3 FROM order_items WHERE order_id=$1 LIMIT 1`,[historical.order_id,buyer.id,fixtureConfig]);
 const state=async()=>{
  const result:Record<string,string>={};
  const memberRows=(await admin.query('SELECT id,member_code,sponsor_id,created_at FROM members ORDER BY id')).rows;
  result.members=createHash('sha256').update(JSON.stringify(memberRows)).digest('hex');
  for(const table of ['orders','order_items','registrations','vouchers','voucher_ownerships','voucher_redemptions','voucher_transfer_batches','voucher_ownership_history','hsu_matrix_positions','commission_allocations','order_shipments','shipment_status_history','registration_commission_configs','manual_vc_orders','manual_vc_submissions','manual_vc_decisions','payments','payment_events']){
   const rows=(await admin.query(`SELECT to_jsonb(t) AS row FROM ${table} t ORDER BY to_jsonb(t)::text`)).rows;
   result[table]=createHash('sha256').update(JSON.stringify(rows)).digest('hex');
  }
  return result;
 };
 const statusInput={action:'memberStatus',memberId:buyer.id,expectedStatus:'Aktif',status:'Suspend',reason:'Synthetic status change'};
 await t.test('only Active ↔ Suspended with reason, real Superadmin/MFA and immutable audit; histories stay intact',async()=>{
  const pendingMember=(await admin.query("INSERT INTO members(status) VALUES('Pending') RETURNING id")).rows[0].id;
  assert.equal((await call({...statusInput,memberId:pendingMember,expectedStatus:'Pending',status:'Aktif'})).status,400);
  assert.equal((await call({...statusInput,memberId:pendingMember})).status,409);
  assert.equal((await call({...statusInput,status:'Pending'})).status,400);
  assert.equal((await call({...statusInput,status:'Blocked'})).status,400);
  assert.equal((await call({...statusInput,reason:'   '})).status,400);
  assert.equal((await call(statusInput,buyer.cookie)).status,403);
  assert.equal((await call(statusInput,null)).status,401);
  assert.equal((await call({...statusInput,actorMemberId:sa.id})).status,400);
  assert.equal((await call({action:'deleteMember',memberId:buyer.id,reason:'not authorized'})).status,400);
  const before=await state();
  await admin.query("CREATE FUNCTION fail_member_status_audit() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN IF NEW.entity_type='MEMBER' THEN RAISE EXCEPTION 'isolated member audit failure';END IF;RETURN NEW;END$$;CREATE TRIGGER fail_member_status_audit BEFORE INSERT ON superadmin_operations_audit FOR EACH ROW EXECUTE FUNCTION fail_member_status_audit()");
  try{await assert.rejects(ops.write(sa.cookie,statusInput));assert.equal((await admin.query('SELECT status FROM members WHERE id=$1',[buyer.id])).rows[0].status,'Aktif');assert.deepEqual(await state(),before);}
  finally{await admin.query('DROP TRIGGER fail_member_status_audit ON superadmin_operations_audit;DROP FUNCTION fail_member_status_audit()');}
  const responses=await Promise.all([call(statusInput),call(statusInput)]);assert.deepEqual(responses.map(r=>r.status).sort(),[200,409]);
  const audit=(await admin.query("SELECT * FROM superadmin_operations_audit WHERE entity_type='MEMBER' AND entity_id=$1",[buyer.id])).rows;
  assert.equal(audit.length,1);assert.equal(audit[0].actor_member_id,sa.id);assert.equal(audit[0].before_snapshot.status,'Aktif');assert.equal(audit[0].after_snapshot.status,'Suspend');assert.ok(audit[0].occurred_at);assert.deepEqual(await state(),before);
  await assert.rejects(admin.query("UPDATE superadmin_operations_audit SET reason='rewrite' WHERE entity_type='MEMBER'"));
  assert.equal((await call({...statusInput,expectedStatus:'Suspend',status:'Aktif'})).status,200);assert.deepEqual(await state(),before);
 });
 await t.test('Suspended cannot create registrations, buy, redeem, transfer or reuse a live session/grant/capability',async()=>{
  const available=(await purchases.wallet(buyer.cookie,{limit:100})).vouchers.find(v=>v.status==='Available')!;
  const grants=createVoucherGrantService({pool:db,auth,secret,lifetimeSeconds:900});
  const email='status-candidate@example.test';const grant=await grants.create(buyer.cookie,{voucherId:available.voucherId,email});
  const sponsorCode=(await admin.query('SELECT member_code FROM members WHERE id=$1',[actors.other.id])).rows[0].member_code;
  const flow=createRegistrationFlow({pool:db,auth,wallet:purchases,verification:()=>registration.service,secret,codeSecret,contextSeconds:900,
   trust:{consent:{version:'synthetic-status-consent',text:'Isolated fixture only'},async defaultSponsor(){return sponsorCode;},async assertPackageAndPayment(client,input){
    assert.ok((await client.query(`SELECT 1 FROM voucher_purchase_issuances i JOIN payments p ON p.id=i.payment_id
      JOIN orders o ON o.id=i.order_id WHERE i.voucher_id=$1 AND o.status='paid'`,[input.voucherId])).rowCount);
   }}});
  const draft={mode:'referral' as const,ref:sponsorCode,voucherId:available.voucherId,packageCode:'OPS-TEST',email,recipient:testRecipient};
  const token=await flow.start(buyer.cookie,draft);const grantToken=await flow.start(null,draft,grant.authorization);
  const authorization=testVoucherAuthorization(buyer.id);
  const currentGroupId=(await ops.read(sa.cookie)).groups.find(g=>g.code==='OPS-TEST')!.id;
  const pendingPurchase=await service.createOrder(buyer.cookie,{groupId:currentGroupId,bankAccountId:bankId,idempotencyKey:'status-existing-pending-order'});
  const consent=await recordConsent(db,{verifiedSubjectRef:'status-blocked-core',consentVersion:'synthetic-status',accepted:true});
  assert.equal((await call(statusInput)).status,200);const before=await state();
  assert.equal((await auth.authenticate(buyer.cookie)).memberId,buyer.id); // live session is not a status override
  await assert.rejects(purchases.createOrder(buyer.cookie,{groupId:currentGroupId,idempotencyKey:'suspended-purchase'}));
  await assert.rejects(service.createOrder(buyer.cookie,{groupId:currentGroupId,bankAccountId:bankId,idempotencyKey:'suspended-manual-purchase'}));
  await assert.rejects(service.submitProof(buyer.cookie,pendingPurchase.orderId,{bytes:image,contentType:'image/png',idempotencyKey:'status-existing-order-proof'}),error=>error instanceof Error&&'code' in error&&error.code==='FORBIDDEN');
  await assert.rejects(admin.query("INSERT INTO orders(member_id,package_id,kind,status) VALUES($1,$2,'REGISTRATION','created')",[buyer.id,packageId]));
  await assert.rejects(transferVouchers(db,{senderMemberId:buyer.id,recipientMemberId:actors.other.id,voucherIds:[available.voucherId],idempotencyKey:'suspended-transfer'}));
  await assert.rejects(withVoucherGrantUse(db,{authorization:grant.authorization,email,secret},async()=>true));
  await assert.rejects(flow.start(buyer.cookie,draft));await assert.rejects(flow.start(null,draft,grant.authorization));
  await assert.rejects(flow.verify(buyer.cookie,token,draft,'manual',{reason:'Synthetic request',evidenceRef:'protected:test'}));
  await assert.rejects(flow.finish(null,grantToken,draft,true));
  await assert.rejects(grants.create(buyer.cookie,{voucherId:available.voucherId,email}));
  await assert.rejects(registerVerifiedForTest(db,{sponsorCode,packageCode:'OPS-TEST',voucherCode:available.code!,verifiedSubjectRef:'status-blocked-core',consentRecordId:consent.consentRecordId,requiredConsentVersion:'synthetic-status',voucherAuthorization:authorization,recipient:testRecipient,idempotencyKey:'suspended-register-core'}));
  await assert.rejects(admin.query(`INSERT INTO voucher_redemptions(voucher_id,registration_id,redeemed_by_member_id,owner_member_id) VALUES($1,$2,$3,$4)`,[available.voucherId,historical.id,historical.member_id,buyer.id]),/Active voucher owner/);
  assert.deepEqual(await state(),before);
  await assert.rejects(admin.query(await readFile(path.join(migrations,'0016_member_status_control.down.sql'),'utf8')));await admin.query('ROLLBACK');
  assert.equal((await call({...statusInput,expectedStatus:'Suspend',status:'Aktif'})).status,200);
  assert.equal((await purchases.wallet(buyer.cookie)).available,'2');
  assert.equal(await withVoucherGrantUse(db,{authorization:grant.authorization,email,secret},async()=>true),true);
  assert.equal((await service.submitProof(buyer.cookie,pendingPurchase.orderId,{bytes:image,contentType:'image/png',idempotencyKey:'status-existing-order-proof'})).status,'Menunggu Verifikasi');
 });
 await t.test('membership lock serializes suspension with an in-flight legitimate transfer',async()=>{
  const available=(await purchases.wallet(buyer.cookie,{limit:100})).vouchers.find(v=>v.status==='Available')!;
  const held=await db.connect();let released=false;
  try{
   await held.query('BEGIN');await held.query('SELECT id FROM members WHERE id=$1 FOR SHARE',[buyer.id]);
   await transferVouchers(db,{senderMemberId:buyer.id,recipientMemberId:actors.other.id,voucherIds:[available.voucherId],idempotencyKey:'status-in-flight-transfer'},held);
   const pid=(await held.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
   const changing=ops.write(sa.cookie,statusInput);let blocked=false;
   for(let i=0;i<100;i++){const waits=await admin.query('SELECT 1 FROM pg_stat_activity WHERE $1=ANY(pg_blocking_pids(pid))',[pid]);if(waits.rowCount){blocked=true;break;}await new Promise(resolve=>setTimeout(resolve,20));}
   assert.equal(blocked,true);await held.query('COMMIT');released=true;await changing;
   const before=await state();await assert.rejects(transferVouchers(db,{senderMemberId:buyer.id,recipientMemberId:actors.other.id,voucherIds:[available.voucherId],idempotencyKey:'status-after-suspension'}));assert.deepEqual(await state(),before);
  }finally{if(!released)await held.query('ROLLBACK');held.release();}
  assert.equal((await call({...statusInput,expectedStatus:'Suspend',status:'Aktif'})).status,200);
 });
 await t.test('suspending a product recipient preserves the valid shipment and its processing',async()=>{
  const input={...statusInput,memberId:historical.member_id};const before=await state();assert.equal((await call(input)).status,200);assert.deepEqual(await state(),before);
  assert.equal((await ops.read(sa.cookie)).shipments.find(s=>s.order_id===shippingId)?.status,'Menunggu Proses');
 });
 const nextProcess=await registration.service.createProcess({email:'ops-browser@example.test',subjectRef:'ops-browser-manual',ip:'127.0.0.1'});
 const browserPending=await registration.service.requestManual(nextProcess,{channel:'email',reason:'Synthetic browser fixture',evidenceRef:'protected:browser-fixture',ip:'127.0.0.1'});
 const browserOrder=await service.createOrder(buyer.cookie,{groupId:(await ops.read(sa.cookie)).groups[0].id,bankAccountId:bankId,idempotencyKey:'ops-browser-order'});
 await service.submitProof(buyer.cookie,browserOrder.orderId,{bytes:image,contentType:'image/png',idempotencyKey:'ops-browser-proof'});
 await t.test('Chromium Superadmin operations desktop/mobile with protected backend',{skip:!process.env.HEPIPRO_BROWSER_APP_URL,timeout:120000},async()=>{
  await testSuperadminBrowser({ops,auth,payments:service,sa,buyer,orderId:browserOrder.orderId,shippingId,manualId:browserPending.requestId});
 });
 await t.test('stale MFA and revoked sessions cannot read or mutate operations',async()=>{
  await admin.query("UPDATE auth_sessions SET mfa_verified_at=clock_timestamp()-interval '1 hour' WHERE member_id=$1 AND state='ACTIVE' AND mfa_method='otp'",[sa.id]);
  assert.equal((await call()).status,403);assert.equal((await call(packageInput)).status,403);assert.equal((await call(statusInput)).status,403);
  await auth.logout(sa.cookie);assert.equal((await call()).status,401);
 });
 }finally{if(pool)await pool.end();if(schema){await admin.query('ROLLBACK');await admin.query('SET search_path TO public');await admin.query(`DROP SCHEMA ${schema} CASCADE`);}await admin.end();await rm(directory,{recursive:true,force:true});}
});
