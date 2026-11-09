import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFile,readdir } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import pg from 'pg';
import { createLoginService,provisionLoginCredential } from '../lib/auth/service.ts';
import { SESSION_COOKIE } from '../lib/auth/primitives.ts';
import { createVerificationService } from '../lib/verification/service.ts';
import { recordConsent } from '../lib/registration/consent.ts';
import { testRecipient } from './helpers/shipping-recipient.ts';
import { testVoucherAuthorization } from './helpers/member-authorization.ts';
import { registerVerifiedForTest } from './helpers/verification.ts';
import { testPolicy } from './helpers/verification.ts';
import { testAuthOptions } from './helpers/member-authorization.ts';
import { createVoucherPurchaseService } from '../lib/vouchers/purchases.ts';
import { createMemberDashboard } from '../lib/dashboard/service.ts';
import { testDashboardBrowser } from './helpers/member-dashboard-browser.ts';
import { handleDashboard } from '../lib/dashboard/http.ts';
test('member dashboard with real sessions and isolated PostgreSQL', {skip:!process.env.HEPIPRO_TEST_DB_URL,timeout:240000},async t=>{
 const url=process.env.HEPIPRO_TEST_DB_URL!;const admin=new pg.Client({connectionString:url});await admin.connect();
 let schema:string|undefined;let pool:pg.Pool|undefined;
 try{
 assert.equal((await admin.query('SELECT current_database() AS db')).rows[0].db,'hepipro_p02a_test');
 schema=`dashboard_${process.pid}_${randomBytes(4).toString('hex')}`;
 await admin.query(`CREATE SCHEMA ${schema}`);await admin.query(`SET search_path TO ${schema}`);
 const dir=path.resolve(import.meta.dirname,'../../../db/migrations');
 for(const file of (await readdir(dir)).filter(f=>f.endsWith('.up.sql')).sort())await admin.query(await readFile(path.join(dir,file),'utf8'));
 pool=new pg.Pool({connectionString:url,max:4,options:`-c search_path=${schema}`,statement_timeout:10000});const db=pool;
    const loginMessages:{code:string;challengeId:string}[]=[];
    const common={pool:db,policy:testPolicy,otpSecret:randomBytes(48).toString('hex'),fingerprintSecret:randomBytes(48).toString('hex'),
      whatsapp:{async send(){throw new Error('Test WA unavailable');}},adminAuth:testAuthOptions};
    const loginOtp=createVerificationService({...common,purpose:'login_mfa',email:{async send(m){loginMessages.push(m);}}});
    
    const auth=createLoginService({pool:db,otp:loginOtp,issuer:'isolated-registration-flow',secret:randomBytes(48).toString('hex'),rateSecret:randomBytes(48).toString('hex'),
      policy:{sessionSeconds:3600,pendingSeconds:300,freshMfaSeconds:300,windowSeconds:900,accountLimit:100,globalLimit:100,passwordMinLength:15}});
    const actors:{id:string;code:string;cookie:string}[]=[];
    for(let i=0;i<3;i++){
      const member=(await admin.query("INSERT INTO members(status,sponsor_id) VALUES('Aktif',$1) RETURNING id,member_code",[i===1?actors[0].id:null])).rows[0];
      const email=`flow-${i}@example.test`;const password='isolated-registration-password';
      await provisionLoginCredential(db,{memberId:member.id,email,password,enabled:true,contactVerificationRef:'synthetic-test-only'},15);
      if(i===2)await admin.query('INSERT INTO verification_superadmins(member_id,enabled) VALUES($1,true)',[member.id]);
      const login=await auth.login({email,password},null);let cookie=`${SESSION_COOKIE}=${login.cookie.value}`;
      if(i===2){const challenge=await auth.sendMfa(cookie);const code=loginMessages.at(-1)!.code;
        cookie=`${SESSION_COOKIE}=${(await auth.verifyMfa(cookie,{...challenge,code,rememberDevice:false})).cookie.value}`;}
      actors.push({id:member.id,code:member.member_code,cookie});
    }
    const [owner,other,sa]=actors;const codeSecret=randomBytes(48).toString('hex');
    const purchases=createVoucherPurchaseService({pool:db,auth,codeSecret,payments:{async verify(notification){
      if(typeof notification!=='string')throw new Error('Test receipt required');
      return {provider:'isolated-test',eventRef:`test-${notification}`,transactionRef:`test-${notification}`,orderId:notification,amountIdr:'1200',currency:'IDR',status:'PAID'};
    }}});
    const group=await purchases.configureGroup(sa.cookie,{code:'TEST-ONLY',buyerRole:'Member',valueGroupRef:'test-equivalence',minimumVouchers:1,
      voucherQuantity:18,grossTotalIdr:'1200',rebateIdr:'0',enabled:true,reason:'Synthetic isolated test values, not production policy'});
    const order=await purchases.createOrder(owner.cookie,{groupId:group.id,idempotencyKey:'test-flow-purchase'});await purchases.confirmPayment(order.orderId);
    const wallet=await purchases.wallet(owner.cookie,{limit:100});const ids=wallet.vouchers.map(v=>v.voucherId);

 const service=createMemberDashboard(db,auth,purchases);const runtime=()=>({service,origin:'https://hepipro.test'});
 const call=(action:'read'|'transfer',body?:unknown,cookie:string|null=owner.cookie,origin='https://hepipro.test')=>handleDashboard(new Request(`https://hepipro.test/v1/member-dashboard${action==='transfer'?'/transfer':''}`,{method:action==='read'?'GET':'POST',headers:{...(cookie?{cookie}:{}),origin,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)}),action,runtime);
 await t.test('own profile, wallet, orders, network; no secret codes or other wallet',async()=>{
   const view=await service.read(owner.cookie);assert.equal(view.profile.memberCode,owner.code);assert.equal(view.wallet?.available,'18');assert.equal(view.network.total,'1');
   assert.equal(view.orders.length,1);assert.equal(view.orders[0].id,order.orderId);
   assert.ok(view.wallet?.vouchers.every(v=>!('code' in v)));
   const otherView=await service.read(other.cookie);assert.equal(otherView.wallet?.available,'0');assert.equal(otherView.orders.length,0);
   assert.equal((await call('read')).headers.get('Cache-Control'),'no-store');
 });
 await t.test('unauthenticated and forged session rejected; user-supplied sender rejected; CSRF blocked',async()=>{
   assert.equal((await call('read',undefined,null)).status,401);
   assert.equal((await call('read',undefined,`${SESSION_COOKIE}=forged`)).status,401);
   const input={recipientCode:other.code,voucherIds:[ids[0]],idempotencyKey:'test-dashboard-transfer'};
   assert.equal((await call('transfer',{...input,senderMemberId:owner.id})).status,400);
   assert.equal((await call('transfer',input,owner.cookie,'https://attacker.test')).status,403);
   assert.equal((await call('transfer',input,sa.cookie)).status,403);
   assert.equal((await call('transfer',{...input,voucherIds:[]})).status,400);
   assert.equal((await call('transfer',{...input,idempotencyKey:7})).status,400);
 });
 await t.test('bulk atomic transfer, retry and history reflect new ownership',async()=>{
   const input={recipientCode:other.code.toLowerCase(),voucherIds:ids.slice(0,2),idempotencyKey:'test-dashboard-bulk'};
   const response=await call('transfer',input);assert.equal(response.status,200);const first=await response.json();const retry=await service.transfer(owner.cookie,input);
   assert.equal(retry.batchId,first.batchId);assert.equal(retry.replayed,true);
   const a=await service.read(owner.cookie),b=await service.read(other.cookie);
   assert.equal(a.wallet?.available,'16');assert.equal(b.wallet?.available,'2');assert.equal(a.history[0].quantity,2);assert.equal(b.history[0].sender,owner.code);
   await assert.rejects(service.transfer(owner.cookie,{...input,voucherIds:[ids[2],ids[0]],idempotencyKey:'test-dashboard-atomic'}));
   assert.equal((await service.read(owner.cookie)).wallet?.available,'16');
   await assert.rejects(service.transfer(other.cookie,{recipientCode:owner.code,voucherIds:[ids[3]],idempotencyKey:'test-dashboard-theft'}));
 });
 await t.test('concurrent duplicate transfer issues one batch and one ownership change',async()=>{
   const input={recipientCode:other.code,voucherIds:[ids[3]],idempotencyKey:'test-dashboard-concurrent'};
   const result=await Promise.all([service.transfer(owner.cookie,input),service.transfer(owner.cookie,input)]);
   assert.equal(result[0].batchId,result[1].batchId);assert.equal(result.filter(r=>r.replayed).length,1);
   const conflict=await Promise.allSettled([service.transfer(owner.cookie,{...input,voucherIds:[ids[4]],idempotencyKey:'test-dashboard-race1'}),service.transfer(owner.cookie,{...input,voucherIds:[ids[4]],idempotencyKey:'test-dashboard-race2'})]);
   assert.equal(conflict.filter(r=>r.status==='fulfilled').length,1);
 });
 let shippingActor:{code:string;cookie:string}|undefined;
 await t.test('shipping belongs only to recipient; sponsor and voucher owner cannot read it',async()=>{
   await admin.query("INSERT INTO packages(kind,code,name,is_active) VALUES('REGISTRATION','DASH-TEST','Synthetic dashboard product',true)");
   const consent=await recordConsent(db,{verifiedSubjectRef:'dashboard-test-candidate',consentVersion:'test-only-v1',accepted:true});
   const issued=(await purchases.wallet(owner.cookie,{limit:100})).vouchers.find(v=>v.voucherId===ids[10])!;
   const registration=await registerVerifiedForTest(db,{sponsorCode:owner.code,packageCode:'DASH-TEST',voucherCode:issued.code!,
     verifiedSubjectRef:'dashboard-test-candidate',consentRecordId:consent.consentRecordId,requiredConsentVersion:'test-only-v1',
     voucherAuthorization:testVoucherAuthorization(owner.id),recipient:testRecipient,idempotencyKey:'test-dashboard-shipping'});
   const member=(await admin.query('SELECT id FROM members WHERE member_code=$1',[registration.memberCode])).rows[0];
   await provisionLoginCredential(db,{memberId:member.id,email:'dashboard-recipient@example.test',password:'isolated-dashboard-password',enabled:true,contactVerificationRef:'synthetic-test-only'},15);
   const session=await auth.login({email:'dashboard-recipient@example.test',password:'isolated-dashboard-password'},null);
   const cookie=`${SESSION_COOKIE}=${session.cookie.value}`;
   shippingActor={code:registration.memberCode,cookie};
   const own=await service.read(cookie);assert.equal(own.orders.length,1);assert.equal(own.orders[0].shippingStatus,'Menunggu Proses');
   assert.equal(own.orders[0].packageName,'Synthetic dashboard product');
   const sender=await service.read(owner.cookie);assert.ok(!sender.orders.some(o=>o.id===own.orders[0].id));
   assert.equal(sender.redeemed,'1');
 });
 await t.test('Chromium desktop/mobile dashboard, real session, transfers, referral and shipment',{skip:!process.env.HEPIPRO_BROWSER_APP_URL,timeout:120000},async()=>{
   assert.ok(shippingActor);await testDashboardBrowser({service,auth,owner,recipient:other,shipping:shippingActor});
 });
 await t.test('logout revokes all dashboard reads and transfers for that session',async()=>{
   await auth.logout(other.cookie);assert.equal((await call('read',undefined,other.cookie)).status,401);
   assert.equal((await call('transfer',{recipientCode:owner.code,voucherIds:[ids[0]],idempotencyKey:'test-dashboard-revoked'},other.cookie)).status,401);
 });
 }finally{if(pool)await pool.end();if(schema){await admin.query('ROLLBACK');await admin.query('SET search_path TO public');await admin.query(`DROP SCHEMA ${schema} CASCADE`);}await admin.end();}
});
