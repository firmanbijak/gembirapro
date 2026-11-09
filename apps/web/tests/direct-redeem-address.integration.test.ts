import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { createMemberCrm } from '../lib/crm/service.ts';
import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import test from 'node:test';
import pg from 'pg';
import { createLoginService, provisionLoginCredential } from '../lib/auth/service.ts';
import { SESSION_COOKIE } from '../lib/auth/primitives.ts';
import { createMemberAccountAccess } from '../lib/auth/member-access.ts';
import { SmtpDeliveryError } from '../lib/verification/smtp.ts';
import { createVerificationService } from '../lib/verification/service.ts';
import { createRegistrationConfiguration, loadRegistrationTrust } from '../lib/registration/configuration.ts';
import { createRegistrationFlow, type FlowDraft } from '../lib/registration/flow.ts';
import { handleRegistrationFlow } from '../lib/registration/flow-http.ts';
import { createVoucherPurchaseService } from '../lib/vouchers/purchases.ts';
import { transferVouchers } from '../lib/vouchers/transfers.ts';
import { saveMemberAddress, assertAddressHierarchy, lookupRegions, type AddressDetails } from '../lib/addresses/service.ts';
import { handleAddressRegions } from '../lib/addresses/http.ts';
import { importRegions } from '../lib/addresses/import-regions.ts';
import { registrationLookupLimit } from '../lib/registration/request-limit.ts';
import { testAuthOptions } from './helpers/member-authorization.ts';
import { testPolicy } from './helpers/verification.ts';

test('direct secret VC + local Smart Address + existing account, shipping and Email retry',{
  skip:!process.env.HEPIPRO_TEST_DB_URL,timeout:180_000,
},async t=>{
  const admin=new pg.Client({connectionString:process.env.HEPIPRO_TEST_DB_URL});await admin.connect();
  let schema:string|undefined,pool:pg.Pool|undefined;
  try{
    assert.equal((await admin.query('SELECT current_database() AS db')).rows[0].db,'hepipro_p02a_test');
    schema='direct_redeem_'+process.pid+'_'+randomBytes(4).toString('hex');
    await admin.query('CREATE SCHEMA '+schema);await admin.query('SET search_path TO '+schema);
    const directory=process.env.HEPIPRO_MIGRATIONS_DIR??path.resolve(import.meta.dirname,'../../../db/migrations');
    for(const file of (await readdir(directory)).filter(f=>f.endsWith('.up.sql')).sort())await admin.query(await readFile(path.join(directory,file),'utf8'));
    await t.test('empty rollback and reapply preserve all previous tables',async()=>{
      await admin.query(await readFile(path.join(directory,'0028_direct_registration_submission.down.sql'),'utf8'));
      await admin.query(await readFile(path.join(directory,'0027_direct_redeem_addresses.down.sql'),'utf8'));
      assert.equal((await admin.query("SELECT to_regclass('order_shipments') AS t")).rows[0].t,'order_shipments');
      await admin.query(await readFile(path.join(directory,'0027_direct_redeem_addresses.up.sql'),'utf8'));
      await admin.query(await readFile(path.join(directory,'0028_direct_registration_submission.up.sql'),'utf8'));
    });
    pool=new pg.Pool({connectionString:process.env.HEPIPRO_TEST_DB_URL,max:2,options:'-c search_path='+schema,statement_timeout:15000});const db=pool;
    await admin.query('BEGIN');
    assert.equal(await importRegions(admin,path.resolve(import.meta.dirname,'../../../db/data/indonesia')),83762);
    await admin.query('COMMIT');
    const region=(await lookupRegions(db,'Sukamaju'))[0];assert.ok(region);
    const details:AddressDetails={street:'Jalan fixture terisolasi',houseNumber:'7',rt:'001',rw:'002',
      ...region,postalCode:region.postalCodes[0]} as AddressDetails;
    // Drop the lookup-only field; it is never accepted as a browser authority.
    const {postalCodes: _postal,...address}=details as AddressDetails&{postalCodes:string[]};void _postal;
    const manual:AddressDetails={...address,regionCode:null,districtCode:null,regencyCode:null,provinceCode:null};
    await t.test('name/postal lookups preserve ambiguous choices and hierarchy validation rejects mismatches',async()=>{
      const byName=await lookupRegions(db,'Sukamaju');assert.ok(byName.length>1);
      assert.ok(new Set(byName.map(r=>r.regionCode)).size>1);
      const shared=(await db.query(`SELECT p FROM indonesia_address_regions,unnest(postal_codes) AS p GROUP BY p HAVING count(*)>1 LIMIT 1`)).rows[0].p;
      const byPostal=await lookupRegions(db,shared);assert.ok(byPostal.length>1);
      assert.ok(byPostal.every(r=>r.postalCodes.includes(shared)));
      await assertAddressHierarchy(db,address);
      await assertAddressHierarchy(db,manual);
      await assert.rejects(assertAddressHierarchy(db,{...address,province:'Wilayah yang tidak cocok'}));
      assert.deepEqual(await lookupRegions(db,"' OR TRUE --"),[]);
      const plan=await db.query("EXPLAIN SELECT code FROM indonesia_address_regions WHERE postal_codes @> ARRAY[$1]::text[]",[shared]);
      assert.ok(plan.rows.some(r=>JSON.stringify(r).includes('indonesia_address_postal_idx')));
    });
    const fingerprintSecret=randomBytes(48).toString('hex'),secret=randomBytes(48).toString('hex'),codeSecret=randomBytes(48).toString('hex');
    await t.test('public geographic GET finds Blimbing without a registration session',async()=>{
      const response=await handleAddressRegions(new Request('https://hepipro.test/v1/address-regions?query=blimbi'),()=>({pool:db,secret}));
      assert.equal(response.status,200);const body=await response.json();
      assert.ok(body.regions.length>0&&body.regions.length<=20);
      assert.ok(body.regions.every((r:{village:string;district:string;regency:string;province:string;postalCodes:string[]})=>[r.village,r.district,r.regency,r.province].some(name=>name.toLowerCase().includes('blimbi'))&&r.postalCodes.every(p=>/^[1-9]\d{4}$/.test(p))));
    });
    const candidateCodes:{code:string}[]=[],mfaCodes:{code:string}[]=[],welcome:{destination:string;code:string}[]=[];
    const shared={pool:db,policy:testPolicy,otpSecret:randomBytes(48).toString('hex'),fingerprintSecret,adminAuth:testAuthOptions,
      whatsapp:{async send(){throw new Error('No external fixture provider');}}};
    const verification=createVerificationService({...shared,purpose:'registration',email:{async send(m){candidateCodes.push(m);}}});
    const mfa=createVerificationService({...shared,purpose:'login_mfa',email:{async send(m){mfaCodes.push(m);}}});
    const auth=createLoginService({pool:db,otp:mfa,issuer:'isolated-direct-redeem',secret,rateSecret:randomBytes(48).toString('hex'),
      policy:{sessionSeconds:3600,pendingSeconds:300,freshMfaSeconds:300,windowSeconds:900,accountLimit:100,globalLimit:1000,passwordMinLength:15}});
    const actors:{id:string;code:string;cookie:string}[]=[];
    for(let i=0;i<3;i++){
      const m=(await admin.query("INSERT INTO members(status) VALUES('Aktif') RETURNING id,member_code")).rows[0];
      const email=`direct-actor-${i}@example.test`,password='isolated-password-direct-test';
      await provisionLoginCredential(db,{memberId:m.id,email,password,enabled:true,contactVerificationRef:'isolated-synthetic-fixture'},15);
      if(i===2)await admin.query('INSERT INTO verification_superadmins(member_id,enabled) VALUES($1,true)',[m.id]);
      const login=await auth.login({email,password},null);let cookie=`${SESSION_COOKIE}=${login.cookie.value}`;
      if(i===2){const challenge=await auth.sendMfa(cookie);cookie=`${SESSION_COOKIE}=${(await auth.verifyMfa(cookie,{...challenge,code:mfaCodes.at(-1)!.code,rememberDevice:false})).cookie.value}`;}
      actors.push({id:m.id,code:m.member_code,cookie});
    }
    const [owner,sponsor,sa]=actors;
    await saveMemberAddress(admin,owner.id,{name:'Pemilik Fixture',phone:'08000000000',details:manual});
    await admin.query(`INSERT INTO pin_types(code,version,name,value_idr,enabled,configured_by)
      VALUES('fixture-equivalence',1,'Synthetic test PIN',1000,true,$1)`,[sa.id]);
    const purchases=createVoucherPurchaseService({pool:db,auth,codeSecret,payments:{async verify(order){
      if(typeof order!=='string')throw new Error('Fixture receipt required');
      return {provider:'isolated-test',eventRef:'test-'+order,transactionRef:'test-'+order,orderId:order,amountIdr:'1000',currency:'IDR',status:'PAID'};
    }}});
    const group=await purchases.configureGroup(sa.cookie,{code:'DIRECT-FIXTURE',buyerRole:'Member',valueGroupRef:'fixture-equivalence',minimumVouchers:1,
      voucherQuantity:20,grossTotalIdr:'1000',rebateIdr:'0',enabled:true,reason:'Isolated synthetic test only'});
    const order=await purchases.createOrder(owner.cookie,{groupId:group.id,idempotencyKey:'direct-fixture-purchase'});await purchases.confirmPayment(order.orderId);
    const vouchers=(await purchases.wallet(owner.cookie,{limit:100})).vouchers;
    const pkg=(await admin.query("INSERT INTO packages(kind,code,name,is_active) VALUES('REGISTRATION','DIRECT-TEST','Synthetic test product',true) RETURNING id")).rows[0];
    await admin.query(`INSERT INTO package_specs(package_id,version,sku_ref,contents,value_idr,product_type,configured_by)
      VALUES($1,1,'DIRECT-TEST-SKU','Fixture only',1000,'PHYSICAL',$2)`,[pkg.id,sa.id]);
    const config=createRegistrationConfiguration(db,auth);
    const legalDocuments=await config.write(sa.cookie,{kind:'consent',version:'DIRECT-TEST-TERMS',privacyVersion:'DIRECT-TEST-PRIVACY',title:'Synthetic terms',body:'ISOLATED TEST ONLY',
      privacyTitle:'Synthetic privacy',privacyBody:'ISOLATED TEST ONLY',status:'Published',approved:true,sourceRef:'isolated-fixture',reason:'Fixture, not official legal text'});
    await config.write(sa.cookie,{kind:'settings',documentId:legalDocuments.id,defaultSponsorCode:sponsor.code,enabled:true,reason:'Fixture only'});
    await config.write(sa.cookie,{kind:'mapping',packageId:pkg.id,groupId:group.id,enabled:true,reason:'Fixture equivalence only'});
    const trust=await loadRegistrationTrust(db);assert.ok(trust);
    let emailFails=false;
    const access=createMemberAccountAccess({pool:db,auth,secret,otpSecret:shared.otpSecret,fingerprintSecret,policy:testPolicy,
      email:{async send(m){if(emailFails)throw new SmtpDeliveryError('NOT_ACCEPTED');welcome.push(m);}}});
    const confirmations:{email:string;token:string}[]=[];
    const flow=createRegistrationFlow({directRedeem:true,pool:db,auth,wallet:purchases,verification:()=>verification,codeSecret,secret,contextSeconds:900,trust,onboarding:access,
      requireCandidateConfirmation:true,async sendConfirmation(email,token){confirmations.push({email,token});}});
    const directFlow=createRegistrationFlow({directRedeem:true,directSubmission:true,pool:db,auth,wallet:purchases,verification:()=>verification,
      codeSecret,secret,contextSeconds:900,trust,onboarding:access});
    const draft=(index:number,mode:'referral'|'member'='referral'):FlowDraft=>({mode,ref:sponsor.code.toLowerCase(),voucherId:vouchers[index].voucherId,packageCode:'DIRECT-TEST',
      email:`direct-candidate-${index}@example.test`,recipient:{name:`Calon Fixture ${index}`,phone:'080000000001',address:'Ignored in favour of one structured address',addressDetails:address}});
    async function proven(index:number,mode:'referral'|'member'='referral',cookie=mode==='member'?sponsor.cookie:null){
      const original=draft(index,mode);const preparing=await flow.start(cookie,original,vouchers[index].code!);
      await assert.rejects(flow.finish(sponsor.cookie,preparing,original,true));
      const resumed=await flow.resume(confirmations.at(-1)!.token);
      const sent=await flow.verify(null,resumed.token,resumed.draft,'send',{});assert.ok(sent.token);
      await flow.verify(null,sent.token,resumed.draft,'verify',{code:candidateCodes.at(-1)!.code});
      return {draft:resumed.draft,token:sent.token};
    }
    const counts=async()=>Promise.all(['members','orders','voucher_redemptions','order_shipments','login_credentials','member_addresses','registration_consents'].map(async table=>(await db.query('SELECT count(*) AS n FROM '+table)).rows[0].n));
    await t.test('public owner name only follows a valid secret, paid provenance and Available status; wallet remains private',async()=>{
      const choices=await flow.choices(null,'referral',sponsor.code);assert.deepEqual(choices.vouchers,[]);
      const own=await flow.directChoices(owner.cookie,vouchers[0].code!,'referral',sponsor.code);assert.equal(own.ownerName,'Pemilik Fixture');
      const other=await flow.directChoices(null,vouchers[0].code!,'referral',sponsor.code);assert.equal(other.ownerName,'Pemilik Fixture');assert.equal(other.sponsorCode,sponsor.code);
      for(const code of ['VC001',randomBytes(32).toString('base64url')])await assert.rejects(flow.directChoices(null,code,'referral',sponsor.code));
      await assert.rejects(flow.start(null,draft(0),'legacy-grant-not-a-secret'));
      await db.query('UPDATE vouchers SET blocked_at=clock_timestamp() WHERE id=$1',[vouchers[8].voucherId]);
      await assert.rejects(flow.directChoices(null,vouchers[8].code!,'referral',sponsor.code));
      const http=await handleRegistrationFlow(new Request('https://fixture.test/voucher-choices',{method:'POST',headers:{origin:'https://untrusted.test','content-type':'application/json'},
        body:JSON.stringify({code:vouchers[0].code,mode:'referral',ref:sponsor.code})}),'voucher-choices',()=>({service:flow,origin:'https://fixture.test',contextSeconds:900}));assert.equal(http.status,403);
    });
    await t.test('cross-owner registration without grant: candidate confirms, one account/order, correct sponsor, owner and immutable address',async()=>{
      const proof=await proven(0,'member');
      const results=await Promise.all([flow.finish(null,proof.token,proof.draft,true),flow.finish(null,proof.token,proof.draft,true)]);
      assert.equal(results[0].registrationId,results[1].registrationId);
      const row=(await db.query(`SELECT r.*,m.sponsor_id,v.owner_member_id,v.redeem_authority,v.sponsor_member_id,s.recipient_name,s.recipient_address_details
        FROM registrations r JOIN members m ON m.id=r.member_id JOIN voucher_redemptions v ON v.registration_id=r.id JOIN order_shipments s ON s.order_id=r.order_id WHERE r.id=$1`,[results[0].registrationId])).rows[0];
      assert.equal(row.owner_member_id,owner.id);assert.equal(row.sponsor_id,sponsor.id);assert.equal(row.sponsor_member_id,sponsor.id);assert.equal(row.redeem_authority,'SECRET_CODE');
      assert.equal((await db.query('SELECT requested_by_member_id FROM voucher_redemptions WHERE registration_id=$1',[row.id])).rows[0].requested_by_member_id,sponsor.id);
      assert.equal(row.recipient_name,proof.draft.recipient.name);assert.deepEqual(row.recipient_address_details,address);
      assert.equal((await db.query('SELECT count(*) AS n FROM order_shipments WHERE voucher_id=$1',[vouchers[0].voucherId])).rows[0].n,'1');
      assert.equal(welcome.filter(m=>m.destination===proof.draft.email).length,1);
      const member=(await db.query('SELECT enabled FROM login_credentials WHERE member_id=$1',[row.member_id])).rows[0];assert.equal(member.enabled,true);
      const login=await access.login(proof.draft.email,welcome.find(m=>m.destination===proof.draft.email)!.code,null);
      assert.ok(login.cookie);await assert.rejects(access.login(proof.draft.email,welcome.find(m=>m.destination===proof.draft.email)!.code,null));
      await saveMemberAddress(admin,row.member_id,{name:row.recipient_name,phone:'080000000001',details:{...manual,street:'Alamat profil diperbarui'}});
      assert.deepEqual((await db.query('SELECT recipient_address_details FROM order_shipments WHERE order_id=$1',[row.order_id])).rows[0].recipient_address_details,address);
      await assert.rejects(db.query("UPDATE order_shipments SET recipient_address_details=jsonb_set(recipient_address_details,'{street}','\"Changed\"') WHERE order_id=$1",[row.order_id]));
      await assert.rejects(db.query('UPDATE order_shipments SET recipient_address_details=NULL WHERE order_id=$1',[row.order_id]));
      await assert.rejects(flow.directChoices(null,vouchers[0].code!,'referral',sponsor.code));
    });
    await t.test('Email failure retries existing onboarding without another account, redemption or order',async()=>{
      const proof=await proven(1);emailFails=true;
      const result=await flow.finish(null,proof.token,proof.draft,true);assert.equal(result.accountAccess,'EMAIL_PENDING');
      const before=await counts();emailFails=false;
      await db.query("UPDATE account_access_requests SET next_attempt_at=clock_timestamp() WHERE state='PENDING'");
      await access.dispatch();
      await flow.finish(null,proof.token,proof.draft,true);assert.deepEqual(await counts(),before);
      assert.equal(welcome.filter(m=>m.destination===proof.draft.email).length,1);
    });
    await t.test('shipment failure rolls back member, contact consumption, account, consent and redemption',async()=>{
      const proof=await proven(2);const before=await counts();
      await admin.query("CREATE FUNCTION fixture_fail_shipment() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'Isolated shipment failure'; END;$$; CREATE TRIGGER fixture_shipment_failure BEFORE INSERT ON order_shipments FOR EACH ROW EXECUTE FUNCTION fixture_fail_shipment()");
      await assert.rejects(flow.finish(null,proof.token,proof.draft,true));assert.deepEqual(await counts(),before);
      await admin.query('DROP TRIGGER fixture_shipment_failure ON order_shipments; DROP FUNCTION fixture_fail_shipment()');
      await flow.finish(null,proof.token,proof.draft,true);
    });
    await t.test('two different candidates racing one secret create exactly one redemption; transfers preserve payment and current owner',async()=>{
      const first=await proven(3);const secondDraft={...draft(3),email:'second-racer@example.test'};
      await flow.start(null,secondDraft,vouchers[3].code!);const second=await flow.resume(confirmations.at(-1)!.token);
      const sent=await flow.verify(null,second.token,second.draft,'send',{});await flow.verify(null,sent.token!,second.draft,'verify',{code:candidateCodes.at(-1)!.code});
      const attempts=await Promise.allSettled([flow.finish(null,first.token,first.draft,true),flow.finish(null,sent.token!,second.draft,true)]);
      assert.equal(attempts.filter(r=>r.status==='fulfilled').length,1);
      await transferVouchers(db,{senderMemberId:owner.id,recipientMemberId:sponsor.id,voucherIds:[vouchers[4].voucherId],idempotencyKey:'direct-transfer-fixture'});
      await saveMemberAddress(admin,sponsor.id,{name:'Pemilik Setelah Transfer',phone:'080000000002',details:manual});
      assert.equal((await flow.directChoices(null,vouchers[4].code!,'referral',owner.code)).ownerName,'Pemilik Setelah Transfer');
      const proof=await proven(4);await flow.finish(null,proof.token,proof.draft,true);
      assert.equal((await db.query('SELECT owner_member_id FROM voucher_redemptions WHERE voucher_id=$1',[vouchers[4].voucherId])).rows[0].owner_member_id,sponsor.id);
      assert.equal((await db.query('SELECT count(*) AS n FROM voucher_ownership_history WHERE voucher_id=$1',[vouchers[4].voucherId])).rows[0].n,'2');
    });
    await t.test('Suspended owner/session and browser claims cannot bypass existing eligibility',async()=>{
      await admin.query("UPDATE members SET status='Suspend' WHERE id=$1",[owner.id]);
      await assert.rejects(flow.directChoices(null,vouchers[5].code!,'referral',sponsor.code));
      await admin.query("UPDATE members SET status='Aktif' WHERE id=$1",[owner.id]);
      await assert.rejects(flow.start(null,{...draft(5),recipient:{...draft(5).recipient,addressDetails:{...address,province:'Wrong hierarchy'}}},vouchers[5].code!));
      await assert.rejects(flow.start(null,{...draft(5),ownerId:owner.id},vouchers[5].code!));
    });
    await t.test('owner can redeem their own VC and no-issuance legacy secrets remain ineligible',async()=>{
      const proof=await proven(5,'referral',owner.cookie);const result=await flow.finish(null,proof.token,proof.draft,true);
      const audit=(await db.query('SELECT v.* FROM voucher_redemptions v WHERE registration_id=$1',[result.registrationId])).rows[0];
      assert.equal(audit.owner_member_id,owner.id);assert.equal(audit.requested_by_member_id,owner.id);
      const legacyCode=randomBytes(32).toString('base64url');
      const legacy=(await db.query("INSERT INTO vouchers(code_hash,payment_confirmed_at) VALUES(decode($1,'hex'),clock_timestamp()) RETURNING id",[
        (await import('node:crypto')).createHash('sha256').update(legacyCode).digest('hex')])).rows[0];
      await db.query('INSERT INTO voucher_ownerships(voucher_id,owner_member_id,verification_ref) VALUES($1,$2,$3)',[legacy.id,owner.id,'synthetic-legacy-without-issuance']);
      await assert.rejects(flow.directChoices(null,legacyCode,'referral',sponsor.code));
    });
    await t.test('redeem/transfer race records whichever owner is current at the serialized redeem',async()=>{
      const proof=await proven(7);
      const results=await Promise.allSettled([flow.finish(null,proof.token,proof.draft,true),
        transferVouchers(db,{senderMemberId:owner.id,recipientMemberId:sponsor.id,voucherIds:[vouchers[7].voucherId],idempotencyKey:'direct-redeem-transfer-race'})]);
      if(results[0].status==='rejected')await flow.finish(null,proof.token,proof.draft,true);
      const rows=(await db.query('SELECT r.owner_member_id,w.owner_member_id AS current_owner FROM voucher_redemptions r JOIN voucher_ownerships w ON w.voucher_id=r.voucher_id WHERE r.voucher_id=$1',[vouchers[7].voucherId])).rows;
      assert.equal(rows.length,1);assert.equal(rows[0].owner_member_id,rows[0].current_owner);
    });
    await t.test('direct submit creates no candidate proof; only real Email login verifies the new account',async()=>{
      const value=draft(10),key='direct-submit-first-account';
      const crm=createMemberCrm(auth,fingerprintSecret);
      const lead=await crm.write(sponsor.cookie,{action:'create',name:'Contact fixture',email:value.email,idempotencyKey:randomUUID()});
      const privateLead=await crm.write(owner.cookie,{action:'create',name:'Other owner private fixture',email:value.email,idempotencyKey:randomUUID()});
      const proofs=(await db.query('SELECT count(*) AS n FROM candidate_verification_proofs')).rows[0].n;
      const beforeMessages=candidateCodes.length,beforeConfirmations=confirmations.length;
      const result=await directFlow.submit(null,value,vouchers[10].code!,key,true);
      const member=(await db.query('SELECT c.* FROM login_credentials c JOIN registrations r ON r.member_id=c.member_id WHERE r.id=$1',[result.registrationId])).rows[0];
      assert.equal(member.contact_verification_ref,'');assert.equal(member.password_hash,null);assert.equal(member.enabled,true);
      await assert.rejects(access.reset(sa.cookie,member.member_id));
      assert.equal(candidateCodes.length,beforeMessages);assert.equal(confirmations.length,beforeConfirmations);
      assert.equal((await db.query('SELECT count(*) AS n FROM candidate_verification_proofs')).rows[0].n,proofs);
      const receipt=(await db.query('SELECT source,proof_id FROM registration_verifications WHERE registration_id=$1',[result.registrationId])).rows[0];
      assert.equal(receipt.source,'DIRECT_SUBMISSION');assert.equal(receipt.proof_id,null);
      assert.equal((await crm.detail(sponsor.cookie,lead.id)).lead.stage,'PROSPECT');
      const countsBefore=await counts();
      assert.equal((await directFlow.submit(null,value,vouchers[10].code!,key,true)).registrationId,result.registrationId);
      assert.deepEqual(await counts(),countsBefore);assert.equal(welcome.filter(m=>m.destination===value.email).length,1);
      await assert.rejects(directFlow.submit(null,{...value,email:'changed@example.test'},vouchers[10].code!,key,true));
      const code=welcome.find(m=>m.destination===value.email)!.code;
      await assert.rejects(access.login('wrong-recipient@example.test',code,null));
      const loggedIn=await access.login(value.email,code,null);
      const cookie=SESSION_COOKIE+'='+loggedIn.cookie.value;
      assert.equal((await auth.authenticate(cookie)).memberId,member.member_id);
      assert.ok((await db.query('SELECT contact_verification_ref FROM login_credentials WHERE member_id=$1',[member.member_id])).rows[0].contact_verification_ref.startsWith('email-otp:'));
      assert.equal((await crm.detail(sponsor.cookie,lead.id)).lead.stage,'REGISTERED');
      assert.equal((await crm.detail(owner.cookie,privateLead.id)).lead.stage,'PROSPECT');
      await assert.rejects(access.login(value.email,code,null));
    });
    await t.test('direct submit validates Email, consent, source and legacy actions in the server',async()=>{
      const value=draft(11);
      const closed=createRegistrationFlow({directRedeem:true,directSubmission:true,closed:true,pool:db,auth,wallet:purchases,
        verification:()=>verification,codeSecret,secret,contextSeconds:900,trust,onboarding:access});
      const gated=await handleRegistrationFlow(new Request('https://fixture.test/submit',{method:'POST',headers:{origin:'https://fixture.test','content-type':'application/json'},
        body:JSON.stringify({draft:value,redeemCode:vouchers[11].code,idempotencyKey:'production-gate-test',accepted:true})}),'submit',()=>({service:closed,origin:'https://fixture.test',contextSeconds:900}));
      assert.equal(gated.status,503);
      for(const email of ['bad','bad@gmail','bad@@gmail.com','a..b@gmail.com'])await assert.rejects(directFlow.submit(null,{...value,email},vouchers[11].code!,'invalid-email-submission',true));
      await assert.rejects(directFlow.submit(null,value,vouchers[11].code!,'missing-consent-direct',false));
      const token=await directFlow.start(null,value,vouchers[11].code!);
      await assert.rejects(directFlow.finish(null,token,value,true));
      for(const action of ['start','send','complete','finish','resume']){
        const response=await handleRegistrationFlow(new Request('https://fixture.test/'+action,{method:'POST',headers:{origin:'https://fixture.test','content-type':'application/json'},body:JSON.stringify({draft:value,redeemCode:vouchers[11].code})}),action,()=>({service:directFlow,origin:'https://fixture.test',contextSeconds:900}));
        assert.equal(response.status,403);
      }
    });
    await t.test('direct submit rollback, retry, concurrency and failed Email do not duplicate business data',async()=>{
      const value=draft(12),key='direct-rollback-submission';
      const before=await counts();
      await admin.query("CREATE FUNCTION fixture_fail_direct() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'Isolated direct failure'; END;$$; CREATE TRIGGER fixture_direct_failure BEFORE INSERT ON order_shipments FOR EACH ROW EXECUTE FUNCTION fixture_fail_direct()");
      await assert.rejects(directFlow.submit(null,value,vouchers[12].code!,key,true));assert.deepEqual(await counts(),before);
      await admin.query('DROP TRIGGER fixture_direct_failure ON order_shipments; DROP FUNCTION fixture_fail_direct()');
      emailFails=true;
      const result=await directFlow.submit(null,value,vouchers[12].code!,key,true);assert.equal(result.accountAccess,'EMAIL_PENDING');
      emailFails=false;await db.query("UPDATE account_access_requests SET next_attempt_at=clock_timestamp() WHERE state='PENDING'");
      await access.dispatch();
      assert.equal((await directFlow.submit(null,value,vouchers[12].code!,key,true)).registrationId,result.registrationId);
      const racing=draft(13),raceKey='direct-concurrent-submission';
      const attempts=await Promise.allSettled(Array.from({length:2},()=>directFlow.submit(null,racing,vouchers[13].code!,raceKey,true)));
      assert.ok(attempts.some(a=>a.status==='fulfilled'));
      const again=await directFlow.submit(null,racing,vouchers[13].code!,raceKey,true);
      assert.equal((await db.query('SELECT count(*) AS n FROM registrations WHERE voucher_id=$1',[racing.voucherId])).rows[0].n,'1');
      assert.equal(welcome.filter(m=>m.destination===racing.email).length,1);assert.ok(again.registrationId);
      const competing=draft(14);
      const different=await Promise.allSettled([
        directFlow.submit(null,competing,vouchers[14].code!,'direct-race-candidate-first',true),
        directFlow.submit(null,{...competing,email:'other-direct-racer@example.test'},vouchers[14].code!,'direct-race-candidate-second',true)]);
      assert.equal(different.filter(a=>a.status==='fulfilled').length,1);
      const duplicate={...draft(15),email:value.email};
      const countBefore=await counts();await assert.rejects(directFlow.submit(null,duplicate,vouchers[15].code!,'direct-duplicate-email-test',true));
      assert.deepEqual(await counts(),countBefore);
      await assert.rejects(admin.query(await readFile(path.join(directory,'0028_direct_registration_submission.down.sql'),'utf8')));await admin.query('ROLLBACK');
    });
    await t.test('browser: direct submit, automatic voucher/address, Email warning, consent and one shipping order',{
      skip:!process.env.HEPIPRO_BROWSER_APP_URL||!process.env.HEPIPRO_PLAYWRIGHT_MODULE,
    },async()=>{
      const observed:{action:string;status:number}[]=[];
      const server=createServer(async(req,res)=>{
        try{
          const chunks:Buffer[]=[];for await(const chunk of req)chunks.push(Buffer.from(chunk));
          const headers=new Headers();for(const [key,value] of Object.entries(req.headers))if(value)headers.set(key,Array.isArray(value)?value.join(';'):value);
          const request=new Request(`https://hepipro.test${req.url}`,{method:req.method,headers,body:req.method==='POST'?Buffer.concat(chunks):undefined});
          const action=new URL(request.url).pathname.split('/').at(-1)!;
          const response=action==='address-regions'?await handleAddressRegions(request,()=>({pool:db,secret})):
            await handleRegistrationFlow(request,action,()=>({service:directFlow,origin:'https://hepipro.test',contextSeconds:900}));
          observed.push({action,status:response.status});
          const outgoing=Object.fromEntries(response.headers);delete outgoing['set-cookie'];
          res.writeHead(response.status,{...outgoing,...(response.headers.has('set-cookie')?{'set-cookie':response.headers.getSetCookie()}:{})});
          res.end(Buffer.from(await response.arrayBuffer()));
        }catch{res.writeHead(500);res.end();}
      });
      await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
      const listening=server.address();assert.ok(listening&&typeof listening==='object');
      const {chromium}=await import(process.env.HEPIPRO_PLAYWRIGHT_MODULE!);
      const browser=await chromium.launch({headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
      let checkpoint='form',closing=false,dropSubmitResponse=true;const errors:string[]=[];
      let debugPage:{screenshot(options:{path:string;fullPage:boolean;animations:'disabled'}):Promise<unknown>}|undefined;
      try{
        const context=await browser.newContext({viewport:{width:390,height:844}});
        await context.route('https://hepipro.test/**',async(route:{request:()=>{url:()=>string};fetch:(opts:unknown)=>Promise<unknown>;fulfill:(opts:unknown)=>Promise<void>;abort:()=>Promise<void>})=>{
          try{const requested=new URL(route.request().url()),target=requested.pathname.startsWith('/v1/')?'http://127.0.0.1:'+listening.port:process.env.HEPIPRO_BROWSER_APP_URL!;
            const response=await route.fetch({url:target+requested.pathname+requested.search});
            if(requested.pathname.endsWith('/submit')&&dropSubmitResponse){dropSubmitResponse=false;await route.abort();return;}
            await route.fulfill({response});
          }catch{if(!closing)errors.push('fixture-transport');await route.abort();}
        });
        const page=await context.newPage();debugPage=page;await page.emulateMedia({reducedMotion:'reduce'});page.on('pageerror',()=>errors.push('script-error'));
        await page.goto('https://hepipro.test/register?ref='+sponsor.code,{waitUntil:'domcontentloaded'});
        await page.getByLabel('Kode PIN',{exact:true}).waitFor();
        assert.equal(await page.getByRole('button',{name:'Periksa PIN',exact:true}).count(),0);
        const sponsorText=await page.locator('p').filter({hasText:/^Sponsor:/}).innerText();
        assert.ok(sponsorText.includes('Pemilik Setelah Transfer'));assert.equal(sponsorText.includes(sponsor.code),false);
        checkpoint='voucher input';
        await page.getByLabel('Kode PIN',{exact:true}).fill(vouchers[9].code!.slice(0,42));
        await page.waitForTimeout(450);
        assert.equal(observed.filter(r=>r.action==='voucher-choices').length,0);
        await page.getByLabel('Kode PIN',{exact:true}).fill(vouchers[9].code!);
        checkpoint='voucher validation';
        await page.locator('strong').filter({hasText:'Pemilik Fixture'}).waitFor();
        assert.equal(await page.getByText(/^Sumber:/).count(),1);
        checkpoint='voucher selection';
        assert.equal(await page.getByLabel('PIN Available',{exact:true}).inputValue(),vouchers[9].voucherId);
        checkpoint='product selection';await page.getByLabel('Paket produk',{exact:true}).selectOption('DIRECT-TEST');
        await page.getByLabel('Nama lengkap',{exact:true}).fill('Calon browser fixture');
        const email='direct-browser-candidate@example.test';
        const emailInput=page.getByLabel('Email calon member',{exact:true});
        await emailInput.fill('tidak-valid@gmail');await emailInput.blur();
        await page.getByRole('alert').filter({hasText:'Masukkan Email yang valid'}).waitFor();
        assert.equal(await emailInput.evaluate((input:HTMLInputElement)=>input.checkValidity()),false);
        await emailInput.fill(email);await emailInput.blur();
        checkpoint='valid Email accepted';
        assert.equal(await emailInput.evaluate((input:HTMLInputElement)=>input.checkValidity()),true);
        assert.equal(await page.getByRole('alert').filter({hasText:'Masukkan Email yang valid'}).count(),0);
        await page.getByLabel('Nomor HP penerima',{exact:true}).fill('080000000009');
        checkpoint='address';assert.equal(await page.getByLabel('Nomor rumah',{exact:true}).count(),0);
        await page.getByRole('button',{name:'Isi alamat',exact:true}).click();
        assert.ok(await page.getByRole('dialog').isVisible());
        await page.getByLabel('Cari desa/kelurahan atau kode pos',{exact:true}).fill('blimbi');
        await page.getByLabel('Saran wilayah',{exact:true}).waitFor();
        assert.ok((await page.getByLabel('Saran wilayah',{exact:true}).innerText()).toLowerCase().includes('blimbi'));
        await page.getByLabel('Cari desa/kelurahan atau kode pos',{exact:true}).fill('Sukamaju');
        assert.equal(await page.getByRole('button',{name:'Cari wilayah',exact:true}).count(),0);
        await page.getByLabel('Saran wilayah',{exact:true}).selectOption(address.regionCode!);
        await page.getByLabel('Alamat lengkap / jalan',{exact:true}).fill('Jalan browser fixture');
        await page.getByLabel('Nomor rumah',{exact:true}).fill('9');
        await page.getByLabel('RT',{exact:true}).fill('001');await page.getByLabel('RW',{exact:true}).fill('002');
        await page.getByRole('button',{name:'Gunakan alamat ini',exact:true}).click();
        assert.equal(await page.getByRole('dialog').isVisible(),false);
        await emailInput.fill('email-tidak-valid');
        await page.getByRole('button',{name:'Daftar & Aktifkan',exact:true}).click();
        await page.getByRole('alert').filter({hasText:'Masukkan Email yang valid'}).waitFor();
        assert.equal(observed.filter(r=>r.action==='submit').length,0);
        await emailInput.fill(email);await emailInput.blur();
        const screenshots=process.env.HEPIPRO_BROWSER_SCREENSHOT_DIR;
        if(screenshots)await mkdir(screenshots,{recursive:true});
        for(const width of [1440,390,320]){
          await page.setViewportSize({width,height:900});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
          assert.ok(await page.locator('input,select,textarea').evaluateAll((nodes:HTMLElement[])=>nodes.every(n=>parseFloat(getComputedStyle(n).fontSize)>=16)));
          await page.evaluate(()=>{if(document.activeElement instanceof HTMLElement)document.activeElement.blur();window.scrollTo(0,0);});
          await page.waitForTimeout(100); // Let resize/scroll paint finish before full-page capture.
          if(screenshots)await page.screenshot({path:path.join(screenshots,'direct-registration-'+width+'.png'),fullPage:true,animations:'disabled'});
        }
        checkpoint='direct submit';
        assert.equal(await page.getByLabel('Kode OTP Email',{exact:true}).count(),0);
        assert.equal(await page.getByRole('button',{name:'Lanjut ke verifikasi',exact:true}).count(),0);
        const confirmationsBefore=confirmations.length;
        await page.getByRole('button',{name:'Daftar & Aktifkan',exact:true}).click();
        await page.getByRole('status').filter({hasText:'Koneksi terputus'}).waitFor();
        // Retry after a lost success response must remain possible with the same key.
        assert.equal(await page.getByRole('button',{name:'Daftar & Aktifkan',exact:true}).isEnabled(),true);
        await page.getByRole('button',{name:'Daftar & Aktifkan',exact:true}).click();
        await page.getByRole('heading',{name:/Member HP[0-9]+ aktif/}).waitFor();
        assert.equal(confirmations.length,confirmationsBefore);
        assert.equal(welcome.filter(m=>m.destination===email).length,1);
        assert.equal((await db.query('SELECT count(*) AS n FROM order_shipments WHERE voucher_id=$1',[vouchers[9].voucherId])).rows[0].n,'1');
        assert.deepEqual(errors,[]);
      }catch(error){
        if(process.env.HEPIPRO_BROWSER_SCREENSHOT_DIR){
          await mkdir(process.env.HEPIPRO_BROWSER_SCREENSHOT_DIR,{recursive:true});
          await debugPage?.screenshot({path:path.join(process.env.HEPIPRO_BROWSER_SCREENSHOT_DIR,'failure.png'),fullPage:true,animations:'disabled'});
          await writeFile(path.join(process.env.HEPIPRO_BROWSER_SCREENSHOT_DIR,'failure.json'),JSON.stringify({checkpoint,errorType:error instanceof Error?error.name:'Unknown',observed,errors}));
        }
        throw new Error('Isolated browser failed at '+checkpoint);
      }
      finally{closing=true;await browser.close();await new Promise<void>(resolve=>server.close(()=>resolve()));}
    });
    await t.test('lookup counters survive failed requests and limit concurrent brute force; history rollback is refused',async()=>{
      const rateSecret=randomBytes(48).toString('hex');
      const results=await Promise.allSettled(Array.from({length:124},()=>registrationLookupLimit(db,rateSecret,'fixture-brute-force')));
      assert.equal(results.filter(r=>r.status==='fulfilled').length,120);
      await assert.rejects(registrationLookupLimit(db,rateSecret,'fixture-brute-force'));
      await assert.rejects(admin.query(await readFile(path.join(directory,'0027_direct_redeem_addresses.down.sql'),'utf8')));await admin.query('ROLLBACK');
      assert.ok((await db.query('SELECT count(*) AS n FROM voucher_redemptions')).rows[0].n>'0');
    });
  }finally{
    await pool?.end();if(schema)await admin.query('DROP SCHEMA '+schema+' CASCADE');await admin.end();
  }
});
