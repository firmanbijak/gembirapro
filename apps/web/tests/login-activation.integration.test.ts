import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFile, readdir, mkdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import test from 'node:test';
import pg from 'pg';
import { createLoginActivationService, activationTokenId, ActivationError } from '../lib/auth/activation.ts';
import { handleLoginActivation } from '../lib/auth/activation-http.ts';
import { createLoginService, provisionLoginCredential } from '../lib/auth/service.ts';
import { handleAuth, type AuthAction } from '../lib/auth/http.ts';
import { SESSION_COOKIE } from '../lib/auth/primitives.ts';
import { createVerificationService } from '../lib/verification/service.ts';
import { createVoucherPurchaseService } from '../lib/vouchers/purchases.ts';
import { createVoucherGrantService } from '../lib/registration/voucher-grants.ts';
import { createRegistrationFlow, type FlowDraft } from '../lib/registration/flow.ts';
import { createRegistrationConfiguration, loadRegistrationTrust } from '../lib/registration/configuration.ts';
import { handleRegistrationFlow } from '../lib/registration/flow-http.ts';
import { createMemberDashboard } from '../lib/dashboard/service.ts';
import { handleDashboard } from '../lib/dashboard/http.ts';
import { createMemberCrm } from '../lib/crm/service.ts';
import { handleCrm } from '../lib/crm/http.ts';
import { testPolicy } from './helpers/verification.ts';
import { testAuthOptions } from './helpers/member-authorization.ts';

test('activation token parser rejects truncated, arbitrary and query-style credentials',()=>{
 for(const value of [null,{},'', 'x'.repeat(80), '123.'+'a'.repeat(43), '00000000-0000-4000-8000-000000000000.'+'a'.repeat(42)])assert.throws(()=>activationTokenId(value),ActivationError);
 const id='00000000-0000-4000-8000-000000000000';
 assert.equal(activationTokenId(id+'.'+'a'.repeat(43)),id);
});

test('registered member securely sets own password and uses existing login/dashboard/CRM',{
 skip:!process.env.HEPIPRO_TEST_DB_URL,timeout:180_000,
},async t=>{
 const url=process.env.HEPIPRO_TEST_DB_URL!,admin=new pg.Client({connectionString:url});await admin.connect();
 let schema:string|undefined,pool:pg.Pool|undefined,server:ReturnType<typeof createServer>|undefined;
 try{
  assert.equal((await admin.query('SELECT current_database() AS db')).rows[0].db,'hepipro_p02a_test');
  schema='login_activation_'+process.pid+'_'+randomBytes(4).toString('hex');
  await admin.query('CREATE SCHEMA '+schema);await admin.query('SET search_path TO '+schema);
  const dir=process.env.HEPIPRO_MIGRATIONS_DIR??path.resolve(import.meta.dirname,'../../../db/migrations');
  for(const file of (await readdir(dir)).filter(f=>f.endsWith('.up.sql')).sort())await admin.query(await readFile(path.join(dir,file),'utf8'));
  await admin.query(await readFile(path.join(dir,'0026_member_account_access.down.sql'),'utf8'));
  await admin.query(await readFile(path.join(dir,'0025_member_login_activation.down.sql'),'utf8'));
  assert.equal((await admin.query("SELECT to_regclass('login_activations') AS t")).rows[0].t,null);
  await admin.query(await readFile(path.join(dir,'0025_member_login_activation.up.sql'),'utf8'));
  await admin.query(await readFile(path.join(dir,'0026_member_account_access.up.sql'),'utf8'));
  pool=new pg.Pool({connectionString:url,max:4,options:'-c search_path='+schema,statement_timeout:15000});const db=pool;
  const fingerprintSecret=randomBytes(48).toString('hex'),secret=randomBytes(48).toString('hex');
  const codes:{code:string;challengeId:string}[]=[],mfaCodes:{code:string}[]=[];
  const shared={pool:db,policy:testPolicy,otpSecret:randomBytes(48).toString('hex'),fingerprintSecret,adminAuth:testAuthOptions,
   whatsapp:{async send(){throw new Error('Test WA unavailable');}}};
  const verification=createVerificationService({...shared,purpose:'registration',email:{async send(m){codes.push(m);}}});
  const otp=createVerificationService({...shared,purpose:'login_mfa',email:{async send(m){mfaCodes.push(m);}}});
  const auth=createLoginService({pool:db,otp,issuer:'isolated-activation',secret,rateSecret:randomBytes(48).toString('hex'),
   policy:{sessionSeconds:3600,pendingSeconds:300,freshMfaSeconds:300,windowSeconds:900,accountLimit:100,globalLimit:1000,passwordMinLength:15}});
  const actors:{id:string;code:string;cookie:string}[]=[];
  for(let i=0;i<2;i++){
   const m=(await admin.query("INSERT INTO members(status) VALUES('Aktif') RETURNING id,member_code")).rows[0];
   const email='activation-actor-'+i+'@example.test',password='isolated-actor-password';
   await provisionLoginCredential(db,{memberId:m.id,email,password,enabled:true,contactVerificationRef:'isolated-fixture'},15);
   if(i===1)await admin.query('INSERT INTO verification_superadmins(member_id,enabled) VALUES($1,true)',[m.id]);
   const login=await auth.login({email,password},null);let cookie=SESSION_COOKIE+'='+login.cookie.value;
   if(i===1){const challenge=await auth.sendMfa(cookie);cookie=SESSION_COOKIE+'='+(await auth.verifyMfa(cookie,{...challenge,code:mfaCodes.at(-1)!.code,rememberDevice:false})).cookie.value;}
   actors.push({id:m.id,code:m.member_code,cookie});
  }
  const [owner,sa]=actors,codeSecret=randomBytes(48).toString('hex');
  const purchases=createVoucherPurchaseService({pool:db,auth,codeSecret,payments:{async verify(orderId){
   if(typeof orderId!=='string')throw new Error('Isolated receipt required');
   return {provider:'isolated-fixture',eventRef:'test-'+orderId,transactionRef:'test-'+orderId,orderId,amountIdr:'1000',currency:'IDR',status:'PAID'};
  }}});
  const group=await purchases.configureGroup(sa.cookie,{code:'ACTIVATION-TEST',buyerRole:'Member',valueGroupRef:'test-only-equivalence',
   minimumVouchers:1,voucherQuantity:16,grossTotalIdr:'1000',rebateIdr:'0',enabled:true,reason:'Synthetic isolated fixture, not official pricing'});
  const order=await purchases.createOrder(owner.cookie,{groupId:group.id,idempotencyKey:'activation-test-purchase'});
  await purchases.confirmPayment(order.orderId);const wallet=await purchases.wallet(owner.cookie,{limit:100}),ids=wallet.vouchers.map(v=>v.voucherId);
  const pkg=(await admin.query("INSERT INTO packages(kind,code,name,is_active) VALUES('REGISTRATION','ACTIVATION-TEST','Synthetic isolated product',true) RETURNING id")).rows[0];
  const config=createRegistrationConfiguration(db,auth);
  const doc=await config.write(sa.cookie,{kind:'consent',version:'ACTIVATION-TEST-TERMS',privacyVersion:'ACTIVATION-TEST-PRIVACY',
   title:'Synthetic fixture terms',body:'ISOLATED TEST ONLY',privacyTitle:'Synthetic fixture privacy',privacyBody:'ISOLATED TEST ONLY',
   status:'Published',approved:true,sourceRef:'isolated-fixture',reason:'Synthetic fixture, no real legal text'});
  await config.write(sa.cookie,{kind:'settings',documentId:doc.id,defaultSponsorCode:owner.code,enabled:true,reason:'Isolated fixture only'});
  await config.write(sa.cookie,{kind:'mapping',packageId:pkg.id,groupId:group.id,enabled:true,reason:'Synthetic equivalence'});
  const trust=await loadRegistrationTrust(db);assert.ok(trust);
  const messages:{destination:string;text:string;subject:string;messageId:string}[]=[];let emailFails=false;
  const policy={lifetimeSeconds:900,passwordMinLength:15,cooldownSeconds:30,windowSeconds:900,accountLimit:100,globalLimit:1000};
  const activation=createLoginActivationService({pool:db,secret,fingerprintSecret,origin:'https://hepipro.test',policy,email:{async send(m){
   if(emailFails)throw new Error('Isolated delivery failure');messages.push(m);
  }}});
  const grants=createVoucherGrantService({pool:db,auth,secret,lifetimeSeconds:900}),confirmations:{email:string;token:string}[]=[];
  const flowOptions={pool:db,auth,wallet:purchases,verification:()=>verification,codeSecret,secret,contextSeconds:900,trust,requireCandidateConfirmation:true,
   async authorizeCandidate(cookie:string|null,voucherId:string,email:string){return (await grants.create(cookie,{voucherId,email})).authorization;},
   async sendConfirmation(email:string,token:string){confirmations.push({email,token});}};
  const flow=createRegistrationFlow({...flowOptions,onboarding:activation});
  const dashboard=createMemberDashboard(db,auth,purchases),crm=createMemberCrm(auth,fingerprintSecret);
  const draft=(index:number,email='activation-candidate-'+index+'@example.test'):FlowDraft=>({
   mode:'referral',ref:owner.code.toLowerCase(),voucherId:ids[index],packageCode:'ACTIVATION-TEST',email,
   recipient:{name:'Synthetic candidate '+index,phone:'+6281234567890',address:'Synthetic fixture street\nCity, postal area'},
  });
  async function proven(index:number,email?:string,selected=flow){
   const d=draft(index,email);await selected.start(owner.cookie,d);
   const resumed=await selected.resume(confirmations.at(-1)!.token);
   const sent=await selected.verify(null,resumed.token,d,'send',{});assert.ok(sent.token);
   await selected.verify(null,sent.token,d,'verify',{code:codes.at(-1)!.code});
   return {d,context:sent.token};
  }
  async function register(index:number,email?:string){
   const prepared=await proven(index,email);const result=await flow.finish(null,prepared.context,prepared.d,true);
   return {...prepared,result};
  }
  const read=async(registrationId:string)=>(await admin.query('SELECT a.*,c.email,c.enabled,c.password_hash FROM login_activations a JOIN login_credentials c ON c.member_id=a.member_id WHERE a.registration_id=$1',[registrationId])).rows[0];
  const link=(email:string)=>new URL(messages.findLast(m=>m.destination===email)!.text.split('\n').at(-1)!).hash.slice('#token='.length);
  const http=async(action:string,body:unknown,origin='https://hepipro.test')=>handleLoginActivation(new Request('https://hepipro.test/v1/auth/activation/'+action,{
   method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)}),action,()=>({origin:'https://hepipro.test',service:activation}));
  const password='candidate-private-password';
  let first:Awaited<ReturnType<typeof register>>;

  await t.test('valid registration atomically reserves one disabled Member account and emails only its verified candidate',async()=>{
   first=await register(0);
   assert.equal(first.result.accountAccess,'EMAIL_SENT');const row=await read(first.result.registrationId);
   assert.equal(row.enabled,false);assert.equal(row.password_hash,null);assert.equal(row.email,first.d.email);
   assert.equal(row.token_hash.length,32);assert.ok(row.token_ciphertext.length>40);assert.equal(row.state,'SENT');
   assert.equal(messages.length,1);assert.equal(messages[0].destination,first.d.email);assert.equal(messages[0].text.includes(password),false);
   assert.equal(messages[0].destination=== 'activation-actor-0@example.test',false);
   assert.equal((await auth.authenticate(owner.cookie)).memberId,owner.id);
   const retry=await flow.finish(null,first.context,first.d,true);assert.equal(retry.registrationId,first.result.registrationId);
   assert.equal(messages.length,1);
   const tables=['members','registrations','voucher_redemptions','order_shipments','registration_verifications'];
   for(const table of tables)assert.ok(Number((await admin.query('SELECT count(*) AS n FROM '+table)).rows[0].n)>0);
   await assert.rejects(auth.login({email:first.d.email,password},null));
  });
  await t.test('invalid proof identity, sponsor confirmation and duplicate email cannot create credentials or partial registration',async()=>{
   const prepared=await proven(1,'activation-actor-0@example.test');
   const tables=['members','registrations','voucher_redemptions','order_shipments','consent_records','login_credentials','login_activations'];
   const counts=async()=>{const values:string[]=[];for(const table of tables)values.push((await admin.query('SELECT count(*) AS n FROM '+table)).rows[0].n);return values;};
   const before=await counts();await assert.rejects(flow.finish(null,prepared.context,prepared.d,true));
   assert.deepEqual(await counts(),before);
   const altered={...first.d,email:'wrong-subject@example.test'};await assert.rejects(flow.finish(null,first.context,altered,true));
   const fresh=draft(2);const sponsorContext=await flow.start(owner.cookie,fresh);
   await assert.rejects(flow.finish(owner.cookie,sponsorContext,fresh,true));
   await assert.rejects(flow.finish(null,first.context,first.d,false));
   assert.deepEqual(await counts(),before);
  });
  await t.test('failure preparing account rolls back member, redeem, consent, shipment and verification consumption',async()=>{
   const failing=createRegistrationFlow({...flowOptions,onboarding:{async prepare(){throw new Error('Isolated account insert failure');},deliverRegistration:activation.deliverRegistration}});
   const prepared=await proven(2,undefined,failing);
   const before=(await admin.query('SELECT count(*) AS n FROM registrations')).rows[0].n;
   await assert.rejects(failing.finish(null,prepared.context,prepared.d,true));
   assert.equal((await admin.query('SELECT count(*) AS n FROM registrations')).rows[0].n,before);
   assert.equal((await admin.query('SELECT count(*) AS n FROM voucher_redemptions WHERE voucher_id=$1',[prepared.d.voucherId])).rows[0].n,'0');
   const retried=await flow.finish(null,prepared.context,prepared.d,true);
   assert.equal(retried.accountAccess,'EMAIL_SENT');
  });
  await t.test('delivery failure queues safe retry; concurrent workers deliver once without a second account',async()=>{
   emailFails=true;const item=await register(3);emailFails=false;
   assert.equal(item.result.accountAccess,'EMAIL_PENDING');const row=await read(item.result.registrationId);
   assert.equal(row.state,'PENDING');assert.equal(row.last_error_code,'DELIVERY_UNAVAILABLE');
   assert.equal(messages.filter(m=>m.destination===item.d.email).length,0);
   await admin.query('UPDATE login_activations SET next_attempt_at=clock_timestamp() WHERE id=$1',[row.id]);
   const sent=await Promise.all([activation.dispatch(10),activation.dispatch(10)]);
   assert.equal(sent.reduce((n,r)=>n+r.sent,0),1);assert.equal(messages.filter(m=>m.destination===item.d.email).length,1);
   assert.equal((await read(item.result.registrationId)).state,'SENT');
   assert.equal((await admin.query('SELECT count(*) AS n FROM login_credentials WHERE member_id=$1',[row.member_id])).rows[0].n,'1');
   assert.deepEqual((await admin.query("SELECT event FROM login_activation_audit WHERE activation_id=$1 ORDER BY id",[row.id])).rows.map(r=>r.event),['PREPARED','RETRY','SENT']);
  });
  await t.test('CSRF, extra role/member fields, invalid tokens and weak passwords are rejected without creating sessions',async()=>{
   const token=link(first.d.email);
   assert.equal((await http('activate',{token,password},'https://evil.test')).status,403);
   assert.equal((await http('activate',{token,password,role:'Superadmin'})).status,400);
   assert.equal((await http('activate',{token,password,memberId:owner.id})).status,400);
   assert.equal((await http('activate',{token,password:'short'})).status,400);
   assert.equal((await http('activate',{token:token.slice(0,-1)+(token.endsWith('a')?'b':'a'),password})).status,422);
   assert.equal((await read(first.result.registrationId)).enabled,false);
   const response=await http('activate',{token,password});
   assert.equal(response.status,200);assert.equal(response.headers.get('set-cookie'),null);
   assert.equal(response.headers.get('cache-control'),'no-store');assert.equal(response.headers.get('referrer-policy'),'no-referrer');
   const row=await read(first.result.registrationId);assert.equal(row.enabled,true);assert.match(row.password_hash,/^scrypt\$/);
   assert.equal(row.token_ciphertext,null);assert.equal(row.state,'COMPLETE');
   assert.equal((await http('activate',{token,password})).status,422);
   const login=await auth.login({email:first.d.email,password},null),cookie=SESSION_COOKIE+'='+login.cookie.value;
   assert.equal(login.state,'ACTIVE');const actor=await auth.authenticate(cookie);assert.equal(actor.role,'Member');assert.equal(actor.memberId,row.member_id);
   assert.equal((await dashboard.read(cookie)).profile.memberCode,first.result.memberCode);
   assert.equal((await crm.read(cookie)).memberCode,first.result.memberCode);
   await assert.rejects(config.read(cookie));assert.equal((await auth.authenticate(owner.cookie)).memberId,owner.id);
   await auth.logout(cookie);await assert.rejects(auth.authenticate(cookie));
  });
  await t.test('two concurrent password activations have exactly one winner and one audit event',async()=>{
   const item=await register(4),token=link(item.d.email);
   const results=await Promise.allSettled([activation.activate(token,password),activation.activate(token,password+'different')]);
   assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
   assert.equal(results.filter(r=>r.status==='rejected').length,1);
   const row=await read(item.result.registrationId);
   assert.equal((await admin.query("SELECT count(*) AS n FROM login_activation_audit WHERE activation_id=$1 AND event='ACTIVATED'",[row.id])).rows[0].n,'1');
   const retry=await flow.finish(null,item.context,item.d,true);assert.equal(retry.registrationId,item.result.registrationId);
   assert.equal((await read(item.result.registrationId)).state,'COMPLETE');
  });
  await t.test('expired links fail; resend rotates expired links only and cannot reset active accounts',async()=>{
   const item=await register(5),old=link(item.d.email),row=await read(item.result.registrationId);
   await admin.query("UPDATE login_activations SET expires_at=created_at+interval '1 microsecond',last_requested_at=clock_timestamp()-interval '60 seconds' WHERE id=$1",[row.id]);
   assert.equal((await http('activate',{token:old,password})).status,422);
   const accepted=await http('resend',{email:item.d.email}),unknown=await http('resend',{email:'unknown-candidate@example.test'});
   assert.equal(accepted.status,202);assert.deepEqual(await accepted.json(),await unknown.json());
   await activation.dispatch();const renewed=link(item.d.email);assert.ok(renewed!==old);
   assert.equal((await http('activate',{token:old,password})).status,422);
   assert.equal((await http('activate',{token:renewed,password})).status,200);
   const before=messages.length;await activation.resend(item.d.email);await activation.dispatch();assert.equal(messages.length,before);
   const pending=await register(6),valid=link(pending.d.email),current=await read(pending.result.registrationId);
   await admin.query("UPDATE login_activations SET last_requested_at=clock_timestamp()-interval '60 seconds' WHERE id=$1",[current.id]);
   await activation.resend(pending.d.email);await activation.dispatch();assert.ok(link(pending.d.email)===valid);
   await activation.resend(pending.d.email);assert.equal((await activation.dispatch()).sent,0);
  });
  await t.test('suspension and changed credential version stop activation and prevent stale email dispatch',async()=>{
   const item=await register(7),token=link(item.d.email),row=await read(item.result.registrationId);
   await admin.query("UPDATE login_activations SET state='PENDING',next_attempt_at=clock_timestamp()-interval '1 minute' WHERE id=$1",[row.id]);
   await admin.query("UPDATE members SET status='Suspend' WHERE id=$1",[row.member_id]);
   assert.equal((await http('activate',{token,password})).status,422);
   const before=messages.length;await activation.resend(item.d.email);await activation.dispatch();assert.equal(messages.length,before);
   emailFails=true;const eligible=await register(11);emailFails=false;
   const queued=await read(eligible.result.registrationId);
   await admin.query('UPDATE login_activations SET next_attempt_at=clock_timestamp() WHERE id=$1',[queued.id]);
   assert.equal((await activation.dispatch(1)).sent,1);
   assert.equal(messages.at(-1)!.destination,eligible.d.email);
   await admin.query("UPDATE members SET status='Aktif' WHERE id=$1",[row.member_id]);
   await admin.query("UPDATE login_credentials SET contact_verification_ref='changed-server-identity' WHERE member_id=$1",[row.member_id]);
   assert.equal((await http('activate',{token,password})).status,422);
   assert.equal((await activation.dispatch(1)).sent,0);
  });
  await t.test('manual email verification uses real Superadmin MFA approval and the same secure activation path',async()=>{
   const d=draft(8);await flow.start(owner.cookie,d);const resumed=await flow.resume(confirmations.at(-1)!.token);
   await flow.verify(null,resumed.token,d,'manual',{reason:'Isolated email channel evidence',evidenceRef:'test-only-evidence'});
   const request=(await admin.query("SELECT id FROM manual_verification_requests WHERE status='Pending' ORDER BY created_at DESC LIMIT 1")).rows[0];
   await verification.decideManualWithSession(auth,sa.cookie,{requestId:request.id,decision:'Approved',reason:'Synthetic email evidence reviewed',evidenceRef:'test-only-reviewed'});
   const result=await flow.finish(null,resumed.token,d,true);assert.equal(result.accountAccess,'EMAIL_SENT');
   assert.equal(messages.at(-1)!.destination,d.email);
   await activation.activate(link(d.email),password);
  });
  await t.test('rate limits persist on failures; malformed input cannot consume expensive password capacity indefinitely',async()=>{
   const limited=createLoginActivationService({pool:db,secret:randomBytes(48).toString('hex'),fingerprintSecret,origin:'https://hepipro.test',
    policy:{...policy,accountLimit:1},email:{async send(){throw new Error('Not used');}}});
   await limited.resend('unknown-limited@example.test');
   await assert.rejects(limited.resend('unknown-limited@example.test'),e=>e instanceof ActivationError&&e.code==='RATE_LIMITED');
   await assert.rejects(limited.activate('invalid',password),e=>e instanceof ActivationError&&e.code==='INVALID_LINK');
   await assert.rejects(limited.activate('invalid',password),e=>e instanceof ActivationError&&e.code==='RATE_LIMITED');
   assert.throws(()=>createLoginActivationService({pool:db,secret,fingerprintSecret,origin:'http://insecure.test',policy,email:{async send(){}}}),ActivationError);
  });
  await t.test('database prevents privileged passwordless accounts, duplicate activation, identity tampering and deleted audit',async()=>{
   const row=await read((await register(9)).result.registrationId);
   await assert.rejects(admin.query("UPDATE login_credentials SET role='Admin',enabled=true WHERE member_id=$1",[row.member_id]));
   await assert.rejects(admin.query('UPDATE login_activations SET member_id=$2 WHERE id=$1',[row.id,owner.id]));
   await assert.rejects(admin.query('UPDATE login_activations SET consumed_at=clock_timestamp(),state=$2,token_ciphertext=NULL WHERE id=$1',[row.id,'COMPLETE']));
   await assert.rejects(admin.query('DELETE FROM login_activation_audit WHERE activation_id=$1',[row.id]));
   await assert.rejects(admin.query('DELETE FROM login_activations WHERE id=$1',[row.id]));
   await assert.rejects(admin.query(await readFile(path.join(dir,'0025_member_login_activation.down.sql'),'utf8')));await admin.query('ROLLBACK');
   assert.equal((await read((await flow.finish(null,first.context,first.d,true)).registrationId)).state,'COMPLETE');
  });

  await t.test('browser E2E: registration confirmation, OTP, activation link, password, real login and own Dashboard/CRM',{
   skip:!process.env.HEPIPRO_BROWSER_APP_URL,timeout:90000,
  },async()=>{
   const browserDraft=draft(10);await flow.start(owner.cookie,browserDraft);const confirmation=confirmations.at(-1)!.token;
   server=createServer(async(req,res)=>{
    try{
     const chunks:Buffer[]=[];for await(const c of req)chunks.push(Buffer.from(c));
     const headers=new Headers();for(const [key,value] of Object.entries(req.headers))if(value)headers.set(key,Array.isArray(value)?value.join(';'):value);
     const request=new Request('https://hepipro.test'+req.url,{method:req.method,headers,body:req.method==='POST'?Buffer.concat(chunks):undefined});
     const pathname=new URL(request.url).pathname;let response:Response;
     if(pathname.startsWith('/v1/registration-flow/'))response=await handleRegistrationFlow(request,pathname.split('/').at(-1)!,()=>({service:flow,origin:'https://hepipro.test',contextSeconds:900}));
     else if(pathname.startsWith('/v1/auth/activation/'))response=await handleLoginActivation(request,pathname.split('/').at(-1)!,()=>({service:activation,origin:'https://hepipro.test'}));
     else if(pathname==='/v1/member-dashboard')response=await handleDashboard(request,'read',()=>({service:dashboard,origin:'https://hepipro.test'}));
     else if(pathname==='/v1/crm')response=await handleCrm(request,()=>({service:crm,origin:'https://hepipro.test'}));
     else {
      const action=pathname.endsWith('/mfa/send')?'sendMfa':pathname.endsWith('/mfa/verify')?'verifyMfa':pathname.split('/').at(-1)!;
      response=await handleAuth(request,action as AuthAction,()=>({service:auth,origin:'https://hepipro.test'}));
     }
     const outgoing=Object.fromEntries(response.headers);delete outgoing['set-cookie'];
     res.writeHead(response.status,{...outgoing,...(response.headers.has('set-cookie')?{'set-cookie':response.headers.getSetCookie()}:{})});
     res.end(Buffer.from(await response.arrayBuffer()));
    }catch{res.writeHead(500);res.end();}
   });
   await new Promise<void>(resolve=>server!.listen(Number(process.env.HEPIPRO_ACTIVATION_FIXTURE_PORT??0),'127.0.0.1',resolve));
   const address=server.address();assert.ok(address&&typeof address==='object');const base='http://127.0.0.1:'+address.port;
   const {chromium}=await import(process.env.HEPIPRO_PLAYWRIGHT_MODULE!);
   const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
   const context=await browser.newContext({viewport:{width:390,height:844}}),errors:string[]=[];let closing=false;
   try{
    await context.addCookies([{name:SESSION_COOKIE,value:owner.cookie.slice(SESSION_COOKIE.length+1),url:'https://hepipro.test',secure:true,httpOnly:true,sameSite:'Strict'}]);
    await context.route('https://hepipro.test/**',async(route:{request:()=>{url:()=>string};fetch:(opts:unknown)=>Promise<unknown>;fulfill:(opts:unknown)=>Promise<void>;abort:()=>Promise<void>})=>{
     try{const requested=new URL(route.request().url()),target=requested.pathname.startsWith('/v1/')?base:process.env.HEPIPRO_BROWSER_APP_URL!;
     const response=await route.fetch({url:target+requested.pathname+requested.search});await route.fulfill({response});}
     catch{if(!closing)errors.push('fixture-transport-error');try{await route.abort();}catch{/* Closing context; no request headers in output. */}}
    });
    const page=await context.newPage();page.on('pageerror',()=>errors.push('script-error'));
    await page.goto('https://hepipro.test/register#confirm='+confirmation);
    await page.getByRole('heading',{name:'Konfirmasi pendaftaran Anda',exact:true}).waitFor();
    await page.getByRole('button',{name:'Kirim OTP Email',exact:true}).click();
    await page.getByRole('status').filter({hasText:'OTP diterima server Email'}).waitFor();
    await page.getByLabel('Kode OTP Email',{exact:true}).fill(codes.at(-1)!.code);
    await page.getByRole('button',{name:'Daftar & Aktifkan',exact:true}).click();
    await page.getByRole('heading',{name:/Member HP[0-9]+ aktif/}).waitFor();
    assert.equal(messages.at(-1)!.destination,browserDraft.email);
    assert.equal(await page.getByRole('link',{name:'Masuk ke akun Anda',exact:true}).getAttribute('href'),'/login?switch=1');
    const sponsorCookie=(await context.cookies()).find((c:{name:string})=>c.name===SESSION_COOKIE)!.value;
    await page.goto('https://hepipro.test/activate-account#token='+link(browserDraft.email));
    await page.getByLabel('Kata sandi baru',{exact:true}).waitFor();
    assert.equal(new URL(page.url()).hash,'');
    const screenshotDir=process.env.HEPIPRO_BROWSER_SCREENSHOT_DIR;
    if(screenshotDir)await mkdir(screenshotDir,{recursive:true});
    for(const width of [320,390,1440]){
     await page.setViewportSize({width,height:900});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
     if(screenshotDir)await page.screenshot({path:path.join(screenshotDir,'activation-'+width+'.png'),fullPage:true});
    }
    await page.getByLabel('Kata sandi baru',{exact:true}).fill(password);
    await page.getByLabel('Ulangi kata sandi',{exact:true}).fill(password);
    await page.getByRole('button',{name:'Simpan kata sandi',exact:true}).click();
    await page.getByRole('heading',{name:'Akun Anda siap',exact:true}).waitFor();
    assert.ok((await context.cookies()).find((c:{name:string})=>c.name===SESSION_COOKIE)!.value===sponsorCookie);
    await page.getByRole('link',{name:'Masuk ke HepiPro →',exact:true}).click();
    await page.getByLabel('Email',{exact:true}).fill(browserDraft.email);
    await page.getByRole('button',{name:'Gunakan kata sandi',exact:true}).click();
    await page.getByLabel('Kata sandi',{exact:true}).fill(password);
    await page.getByRole('button',{name:'Masuk',exact:true}).click();
    await page.waitForURL('https://hepipro.test/dashboard');
    await page.getByRole('heading',{name:'Dashboard Member',exact:true}).waitFor();
    const session=await page.evaluate(async()=>fetch('/v1/auth/session').then(r=>r.json()));
    assert.notEqual(session.memberId,owner.id);assert.equal(session.role,'Member');
    for(const width of [320,390,1440]){
     await page.setViewportSize({width,height:900});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
     if(screenshotDir)await page.screenshot({path:path.join(screenshotDir,'activated-dashboard-'+width+'.png'),fullPage:true});
    }
    await page.goto('https://hepipro.test/dashboard/crm');
    await page.getByRole('heading',{name:'CRM Saya',exact:true}).waitFor();
    assert.equal(errors.length,0);
   }finally{closing=true;await context.unrouteAll({behavior:'wait'});await context.close();await browser.close();}
  });
 }finally{
  if(server)await new Promise<void>(resolve=>server!.close(()=>resolve()));
  if(pool)await pool.end();
  if(schema){await admin.query('RESET search_path');await admin.query('DROP SCHEMA '+schema+' CASCADE');}
  await admin.end();
 }
});
