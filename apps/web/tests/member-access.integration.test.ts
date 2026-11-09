import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFile, readdir, mkdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import test from 'node:test';
import pg from 'pg';
import { SmtpDeliveryError } from '../lib/verification/smtp.ts';
import { LoginError } from '../lib/auth/primitives.ts';
import { transferVouchers } from '../lib/vouchers/transfers.ts';
import { createMemberAccountAccess } from '../lib/auth/member-access.ts';
import { handleMemberAccess } from '../lib/auth/member-access-http.ts';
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
import { createSuperadminOperations } from '../lib/superadmin/service.ts';
import { handleSuperadmin } from '../lib/superadmin/http.ts';
import { testPolicy } from './helpers/verification.ts';
import { testAuthOptions } from './helpers/member-authorization.ts';

test('member code login, recovery and verified Email correction reuse real registration/auth/MFA',{
 skip:!process.env.HEPIPRO_TEST_DB_URL,timeout:180_000,
},async t=>{
 const url=process.env.HEPIPRO_TEST_DB_URL!,admin=new pg.Client({connectionString:url});await admin.connect();
 let schema:string|undefined,pool:pg.Pool|undefined,server:ReturnType<typeof createServer>|undefined;
 try{
  assert.equal((await admin.query('SELECT current_database() AS db')).rows[0].db,'hepipro_p02a_test');
  schema='member_access_'+process.pid+'_'+randomBytes(4).toString('hex');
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
  const messages:{destination:string;code:string;name:string;memberCode:string;kind:string}[]=[];let emailFails=false,emailUnknown=false;
  const accessOptions={pool:db,auth,secret,fingerprintSecret,otpSecret:shared.otpSecret,policy:testPolicy,email:{async send(m:{destination:string;code:string;name:string;memberCode:string;kind:string}){
   if(emailFails)throw new SmtpDeliveryError('NOT_ACCEPTED');if(emailUnknown)throw new SmtpDeliveryError('UNKNOWN');messages.push(m);
  }}};
  const access=createMemberAccountAccess(accessOptions);
  const grants=createVoucherGrantService({pool:db,auth,secret,lifetimeSeconds:900}),confirmations:{email:string;token:string}[]=[];
  const flowOptions={pool:db,auth,wallet:purchases,verification:()=>verification,codeSecret,secret,contextSeconds:900,trust,requireCandidateConfirmation:true,
   async authorizeCandidate(cookie:string|null,voucherId:string,email:string){return (await grants.create(cookie,{voucherId,email})).authorization;},
   async sendConfirmation(email:string,token:string){confirmations.push({email,token});}};
  const flow=createRegistrationFlow({...flowOptions,onboarding:access});
  const dashboard=createMemberDashboard(db,auth,purchases),crm=createMemberCrm(auth,fingerprintSecret);
  const operations=createSuperadminOperations({pool:db,auth,purchases,configuration:config,verification});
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
  const read=async(registrationId:string)=>(await admin.query('SELECT r.*,c.email,c.enabled,c.password_hash FROM member_account_onboarding o JOIN account_access_requests r ON r.id=o.request_id JOIN login_credentials c ON c.member_id=o.member_id WHERE o.registration_id=$1',[registrationId])).rows[0];
  const lastCode=(email:string)=>messages.findLast(m=>m.destination===email)!.code;
  const cool=async(id:string)=>{await admin.query("UPDATE account_access_requests SET requested_at=clock_timestamp()-interval '60 seconds',next_attempt_at=clock_timestamp() WHERE id=$1",[id]);};
  const issueFresh=async(email:string,id:string)=>{await cool(id);await access.request(email);await access.dispatch();return lastCode(email);};
  const http=async(action:string,body:unknown,origin='https://hepipro.test')=>handleMemberAccess(new Request('https://hepipro.test/v1/auth/access/'+action,{
   method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)}),action,()=>({origin:'https://hepipro.test',service:access}));
  let trustedCookie='',trustedEmail='',trustedMember='';
  let first:Awaited<ReturnType<typeof register>>;


  await t.test('registration atomically creates an enabled Member with verified Email and welcome code, without a default password',async()=>{
   first=await register(0);const row=await read(first.result.registrationId);
   assert.equal(row.enabled,true);assert.equal(row.password_hash,null);assert.equal(row.email,first.d.email);
   assert.equal(first.result.accountAccess,'EMAIL_SENT');assert.equal(row.state,'SENT');
   assert.equal(messages.length,1);assert.equal(messages[0].destination,first.d.email);assert.equal(messages[0].name,first.d.recipient.name);
   assert.equal(messages[0].memberCode,first.result.memberCode);assert.ok(/^[0-9]{6}$/.test(messages[0].code));
   assert.equal(messages[0].destination==='activation-actor-0@example.test',false);
   const retry=await flow.finish(null,first.context,first.d,true);assert.equal(retry.registrationId,first.result.registrationId);
   assert.equal(messages.length,1);
   await assert.rejects(auth.login({email:first.d.email,password:messages[0].code},null));
   assert.equal((await auth.authenticate(owner.cookie)).memberId,owner.id);
  });
  await t.test('code login consumes exactly one current OTP and issues only the existing server session',async()=>{
   const response=await http('login',{email:first.d.email,code:lastCode(first.d.email)});
   assert.equal(response.status,200);assert.deepEqual(await response.json(),{state:'ACTIVE'});
   assert.match(response.headers.get('set-cookie')!,/Secure; HttpOnly; SameSite=Strict/);
   const cookie=response.headers.get('set-cookie')!.split(';')[0];
   const actor=await auth.authenticate(cookie);assert.equal(actor.role,'Member');
   const row=await read(first.result.registrationId);assert.equal(actor.memberId,row.member_id);
   assert.equal((await dashboard.read(cookie)).profile.memberCode,first.result.memberCode);
   assert.equal((await crm.read(cookie)).memberCode,first.result.memberCode);await assert.rejects(config.read(cookie));
   const needsStepUp=(e:unknown)=>e instanceof LoginError&&e.code==='MFA_REQUIRED';
   await assert.rejects(purchases.createOrder(cookie,{groupId:group.id,idempotencyKey:'sensitive-code-order'}),needsStepUp);
   await assert.rejects(grants.create(cookie,{voucherId:ids[14],email:'new-grant@example.test'}),needsStepUp);
   await assert.rejects(dashboard.transfer(cookie,{recipientCode:owner.code,voucherIds:[ids[14]],idempotencyKey:'sensitive-code-transfer'}),needsStepUp);
   await transferVouchers(db,{senderMemberId:owner.id,recipientMemberId:row.member_id,voucherIds:[ids[14]],idempotencyKey:'fixture-owned-code-vc'});
   const step=await auth.sendMfa(cookie),stepped=await auth.verifyMfa(cookie,{...step,code:mfaCodes.at(-1)!.code,rememberDevice:false});
   const steppedCookie=SESSION_COOKIE+'='+stepped.cookie.value;
   const purchase=await purchases.createOrder(steppedCookie,{groupId:group.id,idempotencyKey:'sensitive-code-order'});assert.ok(purchase.orderId);
   await dashboard.transfer(steppedCookie,{recipientCode:owner.code,voucherIds:[ids[14]],idempotencyKey:'sensitive-code-transfer'});
   assert.equal((await admin.query('SELECT primary_method FROM auth_sessions WHERE id=$1',[cookie.split('=')[1].split('.')[0]])).rows[0].primary_method,'EMAIL_CODE');
   assert.equal((await http('login',{email:first.d.email,code:lastCode(first.d.email)})).status,401);
   await auth.logout(steppedCookie);await assert.rejects(auth.authenticate(steppedCookie));
  });
  await t.test('duplicate Email and failed account insert roll back every registration side effect',async()=>{
   const d=await proven(1,'activation-actor-0@example.test');
   const count=async()=>(await admin.query('SELECT count(*) AS n FROM registrations')).rows[0].n,before=await count();
   await assert.rejects(flow.finish(null,d.context,d.d,true));assert.equal(await count(),before);
   assert.equal((await admin.query('SELECT count(*) AS n FROM voucher_redemptions WHERE voucher_id=$1',[d.d.voucherId])).rows[0].n,'0');
   const broken=createRegistrationFlow({...flowOptions,onboarding:{async prepare(){throw new Error('Isolated account failure');},deliverRegistration:access.deliverRegistration}});
   const prepared=await proven(2,undefined,broken);await assert.rejects(broken.finish(null,prepared.context,prepared.d,true));
   assert.equal(await count(),before);
   const retry=await flow.finish(null,prepared.context,prepared.d,true);assert.equal(retry.accountAccess,'EMAIL_SENT');
   await assert.rejects(flow.finish(owner.cookie,await flow.start(owner.cookie,draft(15)),draft(15),true));
  });
  await t.test('failed Email retries with fresh OTP and concurrent workers do not duplicate account or accepted welcome',async()=>{
   emailFails=true;const item=await register(3);emailFails=false;assert.equal(item.result.accountAccess,'EMAIL_PENDING');
   const r=await read(item.result.registrationId);assert.equal(r.state,'PENDING');
   assert.equal(messages.filter(m=>m.destination===item.d.email).length,0);
   await admin.query('UPDATE account_access_requests SET next_attempt_at=clock_timestamp() WHERE id=$1',[r.id]);
   const result=await Promise.all([access.dispatch(10),access.dispatch(10)]);assert.equal(result.reduce((n,x)=>n+x.sent,0),1);
   assert.equal(messages.filter(m=>m.destination===item.d.email).length,1);
   assert.equal((await admin.query('SELECT count(*) AS n FROM login_credentials WHERE member_id=$1',[r.member_id])).rows[0].n,'1');
   assert.equal((await read(item.result.registrationId)).state,'SENT');
   assert.equal((await admin.query("SELECT count(*) AS n FROM otp_challenges WHERE process_id=$1 AND status='failed'",[r.process_id])).rows[0].n,'1');
  });
  await t.test('ambiguous SMTP acceptance and expired worker lease never retry automatically or accept the uncertain code',async()=>{
   const item=await register(12),r=await read(item.result.registrationId);
   await cool(r.id);await access.request(item.d.email);emailUnknown=true;await access.dispatch();emailUnknown=false;
   assert.equal((await read(item.result.registrationId)).state,'UNKNOWN');
   const before=messages.length;assert.equal((await access.dispatch()).sent,0);assert.equal(messages.length,before);
   await assert.rejects(access.login(item.d.email,lastCode(item.d.email),null));
   await cool(r.id);await access.request(item.d.email);
   await admin.query("UPDATE account_access_requests SET state='SENDING',lease_token=$2,lease_expires_at=clock_timestamp()-interval '1 second' WHERE id=$1",[r.id,randomBytes(16).toString('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/,'$1-$2-$3-$4-$5')]);
   assert.equal((await access.dispatch()).sent,0);assert.equal((await read(item.result.registrationId)).state,'UNKNOWN');
   await cool(r.id);await access.request(item.d.email);assert.equal((await access.dispatch()).sent,1);
  });
  await t.test('forgotten code cancels earlier code, has cooldown and does not disclose account existence',async()=>{
   const item=await register(4),old=lastCode(item.d.email),r=await read(item.result.registrationId);
   const before=messages.length;await access.request(item.d.email);assert.equal((await access.dispatch()).sent,0);assert.equal(messages.length,before);
   await cool(r.id);const actual=await http('request',{email:item.d.email}),unknown=await http('request',{email:'unknown-code@example.test'});
   assert.equal(actual.status,202);assert.equal(unknown.status,202);assert.deepEqual(await actual.json(),await unknown.json());
   await assert.rejects(access.login(item.d.email,old,null));await access.dispatch();
   const current=lastCode(item.d.email);assert.ok(/^[0-9]{6}$/.test(current));
   const login=await access.login(item.d.email,current,null);assert.equal(login.state,'ACTIVE');
   await assert.rejects(access.login(item.d.email,current,null));
  });
  await t.test('concurrent first recovery requests for an existing account create one queue and one accepted Email',async()=>{
   const before=messages.length;
   const requests=await Promise.all([http('request',{email:'activation-actor-0@example.test'}),http('request',{email:'activation-actor-0@example.test'})]);
   assert.deepEqual(requests.map(r=>r.status),[202,202]);
   const dispatched=await Promise.all([access.dispatch(),access.dispatch()]);assert.equal(dispatched.reduce((n,x)=>n+x.sent,0),1);
   assert.equal(messages.length,before+1);
   assert.equal((await admin.query("SELECT count(*) AS n FROM account_access_requests WHERE member_id=$1 AND purpose='LOGIN'",[owner.id])).rows[0].n,'1');
  });
  await t.test('expired code, bounded guessing, wrong account, cross-purpose proof and concurrent replay all fail closed',async()=>{
   const item=await register(5),r=await read(item.result.registrationId),code=lastCode(item.d.email);
   assert.equal((await http('login',{email:'wrong-account@example.test',code})).status,401);
   const wrongResponse=await http('login',{email:item.d.email,code:code==='000000'?'111111':'000000'}),unknown=await http('login',{email:'unknown-code-login@example.test',code:'000000'});
   assert.equal(wrongResponse.status,unknown.status);assert.deepEqual(await wrongResponse.json(),await unknown.json());
   await admin.query("UPDATE otp_challenges SET expires_at=created_at+interval '1 microsecond' WHERE id=$1",[r.challenge_id]);
   await assert.rejects(access.login(item.d.email,code,null));
   const next=await register(6),row=await read(next.result.registrationId),wrong=lastCode(next.d.email)==='000000'?'111111':'000000';
   for(let i=0;i<testPolicy.maxAttempts;i++)await assert.rejects(access.login(next.d.email,wrong,null));
   assert.equal((await admin.query('SELECT status,attempts FROM otp_challenges WHERE id=$1',[row.challenge_id])).rows[0].status,'locked');
   await assert.rejects(access.login(next.d.email,lastCode(next.d.email),null));
   const race=await register(7),current=lastCode(race.d.email);
   const results=await Promise.allSettled([access.login(race.d.email,current,null),access.login(race.d.email,current,null)]);
   assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
   const proof=(await admin.query('SELECT proof_id FROM account_access_consumptions ORDER BY consumed_at DESC LIMIT 1')).rows[0];
   await assert.rejects(db.query('INSERT INTO login_mfa_consumptions(proof_id,process_id,session_id) SELECT proof_id,process_id,session_id FROM account_access_consumptions WHERE proof_id=$1',[proof.proof_id]));
  });
  await t.test('code login respects MFA and valid Trusted Device; a trusted login is never fresh MFA for sensitive actions',async()=>{
   const item=await register(8);const r=await read(item.result.registrationId);
   await auth.updateTrustedPolicy(sa.cookie,{enabled:true,validityDays:30,reason:'Isolated account access fixture'});
   await auth.setMfaEnabled(sa.cookie,r.member_id,true,'Isolated MFA requirement');
   await cool(r.id);await access.request(item.d.email);await access.dispatch();
   const login=await access.login(item.d.email,lastCode(item.d.email),null);assert.equal(login.state,'MFA_REQUIRED');
   const pending=SESSION_COOKIE+'='+login.cookie.value;await assert.rejects(dashboard.read(pending));
   const challenge=await auth.sendMfa(pending);const verified=await auth.verifyMfa(pending,{...challenge,code:mfaCodes.at(-1)!.code,rememberDevice:true});
   assert.ok(verified.deviceCookie);
   trustedCookie=SESSION_COOKIE+'='+verified.cookie.value+'; '+verified.deviceCookie!.name+'='+verified.deviceCookie!.value;
   trustedEmail=item.d.email;trustedMember=r.member_id;
   await cool(r.id);await access.request(item.d.email);await access.dispatch();
   const trusted=await access.login(item.d.email,lastCode(item.d.email),trustedCookie);assert.equal(trusted.state,'ACTIVE');
   const cookie=SESSION_COOKIE+'='+trusted.cookie.value;
   assert.equal((await auth.authenticate(cookie)).mfaMethod,'trusted_device');
   await assert.rejects(access.requestEmailChange(cookie,'sensitive-new@example.test'));
   const fresh=await access.login(item.d.email,(await issueFresh(item.d.email,r.id)),null);assert.equal(fresh.state,'MFA_REQUIRED');
  });
  await t.test('Superadmin reset requires fresh MFA, displays one code, preserves strong passwords and revokes old sessions/devices',async()=>{
   const r=(await admin.query("SELECT id FROM account_access_requests WHERE member_id=$1 AND purpose='LOGIN'",[trustedMember])).rows[0];await cool(r.id);
   await assert.rejects(access.reset(owner.cookie,trustedMember));
   await admin.query("UPDATE members SET status='Suspend' WHERE id=$1",[sa.id]);
   await assert.rejects(access.reset(sa.cookie,trustedMember));
   await admin.query("UPDATE members SET status='Aktif' WHERE id=$1",[sa.id]);
   const saSession=sa.cookie.split('=')[1].split('.')[0];
   await admin.query("UPDATE auth_sessions SET mfa_verified_at=clock_timestamp()-interval '10 minutes' WHERE id=$1",[saSession]);
   await assert.rejects(access.reset(sa.cookie,trustedMember));
   await admin.query('UPDATE auth_sessions SET mfa_verified_at=clock_timestamp() WHERE id=$1',[saSession]);
   const before=messages.length,result=await access.reset(sa.cookie,trustedMember);assert.ok(/^[0-9]{6}$/.test(result.code));assert.equal(messages.length,before);
   const registration=(await admin.query('SELECT id FROM registrations WHERE member_id=$1',[trustedMember])).rows[0];
   assert.equal(await access.deliverRegistration(registration.id),false); // Operator delivery is never reported as Email sent.
   await assert.rejects(auth.authenticate(trustedCookie));
   assert.equal((await admin.query('SELECT count(*) AS n FROM trusted_devices WHERE member_id=$1 AND revoked_at IS NULL',[trustedMember])).rows[0].n,'0');
   await assert.rejects(access.reset(sa.cookie,trustedMember)); // No repeated reveal/reset during cooldown.
   const login=await access.login(trustedEmail,result.code,trustedCookie);assert.equal(login.state,'MFA_REQUIRED');
   assert.equal((await admin.query('SELECT p.method FROM account_access_consumptions used JOIN candidate_verification_proofs p ON p.id=used.proof_id WHERE used.session_id=$1',[login.cookie.value.split('.')[0]])).rows[0].method,'ADMIN_ACCESS_CODE');
   await assert.rejects(access.login(trustedEmail,result.code,null));
   await assert.rejects(access.reset(sa.cookie,sa.id));
   const ownerHash=(await admin.query('SELECT password_hash FROM login_credentials WHERE member_id=$1',[owner.id])).rows[0].password_hash;
   const ownerRequest=(await admin.query("SELECT id FROM account_access_requests WHERE member_id=$1 AND purpose='LOGIN'",[owner.id])).rows[0];await cool(ownerRequest.id);
   const resetOwner=await access.reset(sa.cookie,owner.id);assert.ok(/^[0-9]{6}$/.test(resetOwner.code));
   assert.equal((await admin.query('SELECT password_hash FROM login_credentials WHERE member_id=$1',[owner.id])).rows[0].password_hash,ownerHash);
   owner.cookie=SESSION_COOKIE+'='+(await auth.login({email:'activation-actor-0@example.test',password:'isolated-actor-password'},null)).cookie.value;
  });
  await t.test('Superadmin helps lost Email only after new contact is verified; old codes/sessions are invalidated',async()=>{
   const item=await register(9),row=await read(item.result.registrationId),oldCode=lastCode(item.d.email),newEmail='corrected-member@example.test';
   const login=await access.login(item.d.email,oldCode,null),oldCookie=SESSION_COOKIE+'='+login.cookie.value;
   await assert.rejects(access.requestEmailChange(owner.cookie,newEmail,row.member_id));
   await access.requestEmailChange(sa.cookie,newEmail,row.member_id);
   await assert.rejects(access.requestEmailChange(sa.cookie,'different-racing@example.test',row.member_id));
   await access.dispatch();
   assert.equal(messages.at(-1)!.destination,newEmail);
   await assert.rejects(access.changeEmail(sa.cookie,'bad-code',row.member_id));
   assert.equal((await admin.query('SELECT email FROM login_credentials WHERE member_id=$1',[row.member_id])).rows[0].email,item.d.email);
   await access.changeEmail(sa.cookie,lastCode(newEmail),row.member_id);
   await assert.rejects(auth.authenticate(oldCookie));await assert.rejects(access.login(item.d.email,oldCode,null));
   await access.request(newEmail);await access.dispatch();
   const next=await access.login(newEmail,lastCode(newEmail),null);assert.equal(next.state,'ACTIVE');
   assert.equal((await auth.authenticate(SESSION_COOKIE+'='+next.cookie.value)).memberId,row.member_id);
   await assert.rejects(access.changeEmail(sa.cookie,lastCode(newEmail),row.member_id));
  });
  await t.test('self Email correction requires fresh MFA and new Email OTP; no cross-account or credential escalation',async()=>{
   const item=await register(10),row=await read(item.result.registrationId),login=await access.login(item.d.email,lastCode(item.d.email),null);
   let cookie=SESSION_COOKIE+'='+login.cookie.value;
   await assert.rejects(access.requestEmailChange(cookie,'self-corrected@example.test'));
   const sent=await auth.sendMfa(cookie),verified=await auth.verifyMfa(cookie,{...sent,code:mfaCodes.at(-1)!.code,rememberDevice:false});cookie=SESSION_COOKIE+'='+verified.cookie.value;
   await access.requestEmailChange(cookie,'self-corrected@example.test');await access.dispatch();
   await assert.rejects(access.changeEmail(owner.cookie,lastCode('self-corrected@example.test'),row.member_id));
   await access.changeEmail(cookie,lastCode('self-corrected@example.test'));await assert.rejects(auth.authenticate(cookie));
   assert.equal((await admin.query('SELECT email FROM login_credentials WHERE member_id=$1',[row.member_id])).rows[0].email,'self-corrected@example.test');
   assert.equal((await admin.query('SELECT role FROM login_credentials WHERE member_id=$1',[row.member_id])).rows[0].role,'Member');
  });
  await t.test('suspended, disabled and privileged accounts do not receive login codes; requests resist CSRF, enumeration and extra fields',async()=>{
   const item=await register(11),r=await read(item.result.registrationId);await admin.query("UPDATE members SET status='Suspend' WHERE id=$1",[r.member_id]);await cool(r.id);
   const before=messages.length;await access.request(item.d.email);await access.dispatch();assert.equal(messages.length,before);
   await assert.rejects(access.login(item.d.email,lastCode(item.d.email),null));
   await access.request('activation-actor-1@example.test');await access.dispatch();assert.equal(messages.length,before);
   assert.equal((await http('request',{email:'unknown@example.test'},'https://evil.test')).status,403);
   assert.equal((await http('login',{email:first.d.email,code:'000000',role:'Superadmin'})).status,400);
   const limited=createMemberAccountAccess({...accessOptions,policy:{...testPolicy,sendLimit:1},fingerprintSecret:randomBytes(48).toString('hex')});
   await limited.request('unknown-limit@example.test');await assert.rejects(limited.request('unknown-limit@example.test'));
  });
  await t.test('rollback protects accounts/audit and OTP codes never appear in persisted queue or audit fields',async()=>{
   await assert.rejects(admin.query('DELETE FROM account_access_audit'));
   const cols=(await admin.query("SELECT column_name FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='account_access_requests'")).rows.map(r=>r.column_name);
   assert.equal(cols.includes('code'),false);assert.equal(cols.includes('password'),false);
   await assert.rejects(admin.query(await readFile(path.join(dir,'0026_member_account_access.down.sql'),'utf8')));await admin.query('ROLLBACK');
   assert.ok((await admin.query("SELECT count(*) AS n FROM account_access_audit WHERE event='ACCESS_RESET'")).rows[0].n>'0');
  });

  await t.test('browser E2E: candidate confirmation → registration OTP → welcome code → login → own Dashboard and CRM',{
   skip:!process.env.HEPIPRO_BROWSER_APP_URL,timeout:90000,
  },async()=>{
   const browserDraft=draft(13);await flow.start(owner.cookie,browserDraft);const confirmation=confirmations.at(-1)!.token;
   server=createServer(async(req,res)=>{
    try{
     const chunks:Buffer[]=[];for await(const c of req)chunks.push(Buffer.from(c));
     const headers=new Headers();for(const [key,value] of Object.entries(req.headers))if(value)headers.set(key,Array.isArray(value)?value.join(';'):value);
     const request=new Request('https://hepipro.test'+req.url,{method:req.method,headers,body:req.method==='POST'?Buffer.concat(chunks):undefined});
     const pathname=new URL(request.url).pathname;let response:Response;
     if(pathname.startsWith('/v1/registration-flow/'))response=await handleRegistrationFlow(request,pathname.split('/').at(-1)!,()=>({service:flow,origin:'https://hepipro.test',contextSeconds:900}));
     else if(pathname.startsWith('/v1/auth/access/')){
      const action=pathname.split('/').at(-1)!;response=await handleMemberAccess(request,action,()=>({service:access,origin:'https://hepipro.test'}));
      if(response.status===202)await access.dispatch(5);
     }
     else if(pathname==='/v1/superadmin-operations')response=await handleSuperadmin(request,()=>({service:operations,origin:'https://hepipro.test'}));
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
   const context=await browser.newContext({viewport:{width:390,height:844}}),errors:string[]=[];let closing=false,checkpoint='registrasi';
   const page=await context.newPage();
   try{
    await context.addCookies([{name:SESSION_COOKIE,value:owner.cookie.slice(SESSION_COOKIE.length+1),url:'https://hepipro.test',secure:true,httpOnly:true,sameSite:'Strict'}]);
    await context.route('https://hepipro.test/**',async(route:{request:()=>{url:()=>string};fetch:(opts:unknown)=>Promise<unknown>;fulfill:(opts:unknown)=>Promise<void>;abort:()=>Promise<void>})=>{
     try{const requested=new URL(route.request().url()),target=requested.pathname.startsWith('/v1/')?base:process.env.HEPIPRO_BROWSER_APP_URL!;
      const response=await route.fetch({url:target+requested.pathname+requested.search});await route.fulfill({response});
     }catch{if(!closing)errors.push('fixture-transport-error');try{await route.abort();}catch{/* No request-header logging. */}}
    });
    page.on('pageerror',()=>errors.push('script-error'));
    await page.goto('https://hepipro.test/register#confirm='+confirmation);
    await page.getByRole('heading',{name:'Konfirmasi pendaftaran Anda',exact:true}).waitFor();
    await page.getByRole('button',{name:'Kirim OTP Email',exact:true}).click();
    await page.getByRole('status').filter({hasText:'OTP diterima server Email'}).waitFor();
    await page.getByLabel('Kode OTP Email',{exact:true}).fill(codes.at(-1)!.code);
    await page.getByRole('button',{name:'Daftar & Aktifkan',exact:true}).click();
    await page.getByRole('heading',{name:/Member HP[0-9]+ aktif/}).waitFor();
    assert.equal(messages.at(-1)!.destination,browserDraft.email);
    assert.equal(await page.getByRole('link',{name:'Masuk dengan kode Email',exact:true}).getAttribute('href'),'/login?switch=1&method=code');
    assert.equal((await auth.authenticate(owner.cookie)).memberId,owner.id);
    checkpoint='login kode';await page.getByRole('link',{name:'Masuk dengan kode Email',exact:true}).click();
    await page.getByLabel('Email',{exact:true}).fill(browserDraft.email);
    const screenshotDir=process.env.HEPIPRO_BROWSER_SCREENSHOT_DIR;if(screenshotDir)await mkdir(screenshotDir,{recursive:true});
    for(const width of [320,390,1440]){
     await page.setViewportSize({width,height:900});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
     assert.ok(await page.locator('input,button').evaluateAll((nodes:HTMLElement[])=>nodes.every(n=>n.getBoundingClientRect().height>=48)));
     assert.ok(await page.locator('input').evaluateAll((nodes:HTMLElement[])=>nodes.every(n=>parseFloat(getComputedStyle(n).fontSize)>=16)));
     assert.ok(await page.locator('label').evaluateAll((nodes:HTMLElement[])=>nodes.every(n=>parseFloat(getComputedStyle(n).fontSize)>=14)));
     assert.ok(await page.locator('img[src*="hepi-login"]').count());
     if(screenshotDir)await page.screenshot({path:path.join(screenshotDir,'code-login-'+width+'.png'),fullPage:true,animations:'disabled'});
    }
    const loginCode=page.getByLabel('Kode login 6 karakter',{exact:true});
    assert.equal(await loginCode.getAttribute('type'),'password');
    await page.getByLabel('Email',{exact:true}).focus();await page.keyboard.press('Tab');
    assert.ok(await loginCode.evaluate((n:HTMLElement)=>n===document.activeElement));
    await loginCode.fill(lastCode(browserDraft.email));await page.keyboard.press('Tab');await page.keyboard.press('Space');
    assert.equal(await loginCode.getAttribute('type'),'text');
    await page.getByRole('button',{name:'Sembunyikan kode login',exact:true}).click();
    assert.equal(await loginCode.getAttribute('type'),'password');
    let release:(()=>void)|undefined,calls=0;const pending=new Promise<void>(resolve=>{release=resolve;});
    await page.route('**/v1/auth/access/login',async(route:{fallback:()=>Promise<void>})=>{calls++;await pending;await route.fallback();});
    await page.getByRole('button',{name:'Masuk',exact:true}).click();
    try{
     await page.getByRole('button',{name:'Memproses…',exact:true}).waitFor();
     assert.ok(await loginCode.isDisabled());
     await page.locator('form').evaluate((n:HTMLElement)=>n.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
    }finally{release!();}
    await page.waitForURL('https://hepipro.test/dashboard');assert.equal(calls,1);
    await page.unroute('**/v1/auth/access/login');
    await page.getByRole('heading',{name:'Dashboard Member',exact:true}).waitFor();
    const actor=await page.evaluate(async()=>fetch('/v1/auth/session').then(r=>r.json()));assert.notEqual(actor.memberId,owner.id);assert.equal(actor.role,'Member');
    await page.goto('https://hepipro.test/dashboard/crm');await page.getByRole('heading',{name:'CRM Saya',exact:true}).waitFor();
    await page.goto('https://hepipro.test/login');await page.waitForURL('https://hepipro.test/dashboard');
    checkpoint='pemulihan kode';
    // Recovery uses the same UI, not a fabricated token or password reset.
    await page.evaluate(async()=>fetch('/v1/auth/logout',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'}));
    const requestRow=(await admin.query("SELECT id FROM account_access_requests WHERE member_id=$1 AND purpose='LOGIN'",[actor.memberId])).rows[0];await cool(requestRow.id);
    await page.goto('https://hepipro.test/login?switch=1&method=code');await page.getByLabel('Email',{exact:true}).fill(browserDraft.email);
    await page.getByRole('button',{name:'Kirim Kode Login Email',exact:true}).click();
    await page.getByRole('status').filter({hasText:'Jika Email terdaftar'}).waitFor();
    checkpoint='pemulihan: siapkan expiry';const expired=lastCode(browserDraft.email);
    const challenge=(await admin.query('SELECT challenge_id FROM account_access_requests WHERE id=$1',[requestRow.id])).rows[0].challenge_id;
    await admin.query("UPDATE otp_challenges SET expires_at=created_at+interval '1 microsecond' WHERE id=$1",[challenge]);
    checkpoint='pemulihan: masukkan kode expired';await page.getByLabel('Kode login 6 karakter',{exact:true}).fill(expired);
    await page.getByRole('button',{name:'Masuk',exact:true}).click();
    checkpoint='pemulihan: pesan expiry';await page.locator('form').getByRole('alert').filter({hasText:'Email atau kode tidak sesuai'}).waitFor();
    checkpoint='pemulihan: fokus error';assert.ok(await page.locator('form').getByRole('alert').evaluate((n:HTMLElement)=>n===document.activeElement));
    if(screenshotDir)await page.screenshot({path:path.join(screenshotDir,'code-login-expired-1440.png'),fullPage:true,animations:'disabled',mask:[page.getByLabel('Kode login 6 karakter',{exact:true})]});
    checkpoint='pemulihan: sesi tetap ditolak';assert.equal(await page.evaluate(async()=>(await fetch('/v1/auth/session')).status),401);
    await cool(requestRow.id);
    await page.getByRole('button',{name:'Kirim Kode Login Email',exact:true}).click();
    await page.getByRole('status').filter({hasText:'Jika Email terdaftar'}).waitFor();
    await page.getByLabel('Kode login 6 karakter',{exact:true}).fill(lastCode(browserDraft.email));
    await page.getByRole('button',{name:'Masuk',exact:true}).click();await page.waitForURL('https://hepipro.test/dashboard');
    await page.getByRole('heading',{name:'Dashboard Member',exact:true}).waitFor();
    checkpoint='reset Superadmin';
    // Admin reset is shown only through the real Superadmin session/MFA API.
    await context.addCookies([{name:SESSION_COOKIE,value:sa.cookie.slice(SESSION_COOKIE.length+1),url:'https://hepipro.test',secure:true,httpOnly:true,sameSite:'Strict'}]);
    await cool(requestRow.id);
    await page.goto('https://hepipro.test/superadmin');await page.getByRole('heading',{name:'Pusat Operasional',exact:true}).waitFor();
    const memberCode=(await admin.query('SELECT member_code FROM members WHERE id=$1',[actor.memberId])).rows[0].member_code;
    await page.getByRole('button',{name:'Akses Login '+memberCode,exact:true}).click();
    await page.getByRole('button',{name:'Reset Akses Login',exact:true}).click();
    await page.getByRole('button',{name:'Konfirmasi Reset Akses',exact:true}).click();
    const displayed=page.getByText(/^[0-9]{6}$/,{exact:true});await displayed.waitFor();
    const resetCode=await displayed.textContent();assert.ok(/^[0-9]{6}$/.test(resetCode));
    await page.getByRole('button',{name:'Sembunyikan kode',exact:true}).click();assert.equal(await displayed.count(),0);
    await page.goto('https://hepipro.test/login?switch=1&method=code');await page.getByLabel('Email',{exact:true}).fill(browserDraft.email);
    await page.getByLabel('Kode login 6 karakter',{exact:true}).fill(resetCode);
    await page.getByRole('button',{name:'Masuk',exact:true}).click();await page.waitForURL('https://hepipro.test/dashboard');
    checkpoint='koreksi Email';await page.goto('https://hepipro.test/dashboard/akun');await page.getByRole('heading',{name:'Keamanan akun',exact:true}).waitFor();
    await page.getByText('Verifikasi keamanan tambahan',{exact:true}).click();
    checkpoint='kirim MFA akun';await page.getByRole('button',{name:'Kirim kode keamanan',exact:true}).click();
    await page.getByLabel('Kode keamanan',{exact:true}).waitFor();
    checkpoint='verifikasi MFA akun';await page.getByLabel('Kode keamanan',{exact:true}).fill(mfaCodes.at(-1)!.code);
    await page.getByRole('button',{name:'Verifikasi keamanan',exact:true}).click();
    await page.getByRole('status').filter({hasText:'Verifikasi keamanan berhasil'}).waitFor();
    checkpoint='minta koreksi Email';await page.getByText('Ubah Email login',{exact:true}).click();
    const corrected='browser-corrected-member@example.test';
    await page.getByLabel('Email baru',{exact:true}).fill(corrected);
    for(const width of [320,390,1440]){
     await page.setViewportSize({width,height:900});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
     assert.ok(await page.getByLabel('Email baru',{exact:true}).evaluate((node:HTMLElement)=>parseFloat(getComputedStyle(node).fontSize)>=16));
     if(screenshotDir)await page.screenshot({path:path.join(screenshotDir,'account-security-'+width+'.png'),fullPage:true,animations:'disabled'});
    }
    await page.getByRole('button',{name:'Kirim verifikasi Email baru',exact:true}).click();
    await page.getByLabel('Kode Email baru',{exact:true}).waitFor();
    checkpoint='konfirmasi Email baru';await page.getByLabel('Kode Email baru',{exact:true}).fill(lastCode(corrected));
    await page.getByRole('button',{name:'Simpan Email terverifikasi',exact:true}).click();
    await page.getByRole('status').filter({hasText:'Email terverifikasi diperbarui'}).waitFor();
    assert.equal((await context.cookies()).some((c:{name:string})=>c.name===SESSION_COOKIE),false);
    checkpoint='login kembali setelah koreksi Email';
    assert.ok(await page.getByRole('link',{name:'Masuk dengan Email baru',exact:true}).evaluate((n:HTMLElement)=>n.getBoundingClientRect().height>=48));
    await page.getByRole('link',{name:'Masuk dengan Email baru',exact:true}).click();
    await page.getByLabel('Email',{exact:true}).fill(corrected);await cool(requestRow.id);
    await page.getByRole('button',{name:'Kirim Kode Login Email',exact:true}).click();
    await page.getByRole('status').filter({hasText:'Jika Email terdaftar'}).waitFor();
    await page.getByLabel('Kode login 6 karakter',{exact:true}).fill(lastCode(corrected));
    await page.getByRole('button',{name:'Masuk',exact:true}).click();await page.waitForURL('https://hepipro.test/dashboard');
    await page.getByRole('heading',{name:'Dashboard Member',exact:true}).waitFor();
    assert.equal(errors.length,0);
   }catch(error){
    const kind=error instanceof Error?error.name:'Unknown';
    if(checkpoint.startsWith('pemulihan')&&process.env.HEPIPRO_BROWSER_SCREENSHOT_DIR)await page.screenshot({path:path.join(process.env.HEPIPRO_BROWSER_SCREENSHOT_DIR,'recovery-diagnostic.png'),fullPage:true,animations:'disabled',mask:[page.locator('input')]});
    throw new Error('Browser account-access failed at '+checkpoint+' ('+kind+'); secret diagnostics suppressed');
   }finally{closing=true;await context.unrouteAll({behavior:'wait'});await context.close();await browser.close();}
  });
 }finally{
  if(server)await new Promise<void>(resolve=>server!.close(()=>resolve()));
  if(pool)await pool.end();
  if(schema){await admin.query('RESET search_path');await admin.query('DROP SCHEMA '+schema+' CASCADE');}
  await admin.end();
 }
});
