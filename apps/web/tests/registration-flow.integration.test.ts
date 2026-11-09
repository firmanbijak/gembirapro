import { createProductSales } from '../lib/commissions/sales.ts';
import { createPlanRegistry, type ApprovedPlanRecord } from '../lib/commissions/plans.ts';
import { configureCommissions } from '../lib/commissions/management.ts';
import type { VerifiedCompanyPayment } from '../lib/vouchers/purchase-primitives.ts';
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import test from "node:test";
import pg from "pg";
import { createLoginService, provisionLoginCredential } from "../lib/auth/service.ts";
import { SESSION_COOKIE } from "../lib/auth/primitives.ts";
import { createVerificationService } from "../lib/verification/service.ts";
import { testPolicy } from "./helpers/verification.ts";
import { signedTestMemberToken, testAuthOptions } from "./helpers/member-authorization.ts";
import { createVoucherPurchaseService } from "../lib/vouchers/purchases.ts";
import { transferVouchers } from "../lib/vouchers/transfers.ts";
import { createRegistrationFlow, FlowError, type FlowDraft, type FlowTrust } from "../lib/registration/flow.ts";
import { handleRegistrationFlow } from "../lib/registration/flow-http.ts";
import { createRegistrationConfiguration,loadRegistrationTrust,readPublishedRegistrationDocument } from "../lib/registration/configuration.ts";
import { createVoucherGrantService } from "../lib/registration/voucher-grants.ts";
import { sha256 } from "../lib/vouchers/purchase-primitives.ts";

test('registration flow HTTP E2E: real sessions, OTP/manual, consent, redeem, activation and shipment',{
  skip:!process.env.HEPIPRO_TEST_DB_URL,timeout:120_000,
},async t=>{
  const url=process.env.HEPIPRO_TEST_DB_URL!;
  const admin=new pg.Client({connectionString:url});await admin.connect();
  let schema:string|undefined;let pool:pg.Pool|undefined;let server:ReturnType<typeof createServer>|undefined;
  try{
    assert.equal((await admin.query('SELECT current_database() AS db')).rows[0].db,'hepipro_p02a_test');
    schema=`registration_flow_${process.pid}_${randomBytes(4).toString('hex')}`;
    await admin.query(`CREATE SCHEMA ${schema}`);await admin.query(`SET search_path TO ${schema}`);
    const dir=process.env.HEPIPRO_MIGRATIONS_DIR??path.resolve(import.meta.dirname,'../../../db/migrations');
    for(const f of (await readdir(dir)).filter(f=>f.endsWith('.up.sql')).sort())await admin.query(await readFile(path.join(dir,f),'utf8'));
    await admin.query(await readFile(path.join(dir,'0026_member_account_access.down.sql'),'utf8'));
    await admin.query(await readFile(path.join(dir,'0025_member_login_activation.down.sql'),'utf8'));
    await admin.query(await readFile(path.join(dir,'0023_crm_smart_reminders.down.sql'),'utf8'));
    await admin.query(await readFile(path.join(dir,'0022_crm_daily_followup.down.sql'),'utf8'));
    await admin.query(await readFile(path.join(dir,'0021_crm_internal_automation.down.sql'),'utf8'));
    await admin.query(await readFile(path.join(dir,'0020_member_crm.down.sql'),'utf8'));
    await admin.query(await readFile(path.join(dir,'0014_registration_document_publication.down.sql'),'utf8'));
    await admin.query(await readFile(path.join(dir,'0013_registration_readiness.down.sql'),'utf8'));
    assert.equal((await admin.query("SELECT to_regclass('registration_settings') AS table_name")).rows[0].table_name,null);
    await admin.query(await readFile(path.join(dir,'0013_registration_readiness.up.sql'),'utf8'));
    await admin.query(await readFile(path.join(dir,'0014_registration_document_publication.up.sql'),'utf8'));
    await admin.query(await readFile(path.join(dir,'0020_member_crm.up.sql'),'utf8'));
    await admin.query(await readFile(path.join(dir,'0021_crm_internal_automation.up.sql'),'utf8'));
    await admin.query(await readFile(path.join(dir,'0022_crm_daily_followup.up.sql'),'utf8'));
    await admin.query(await readFile(path.join(dir,'0023_crm_smart_reminders.up.sql'),'utf8'));
    await admin.query(await readFile(path.join(dir,'0025_member_login_activation.up.sql'),'utf8'));
    await admin.query(await readFile(path.join(dir,'0026_member_account_access.up.sql'),'utf8'));
    pool=new pg.Pool({connectionString:url,max:4,options:`-c search_path=${schema}`,statement_timeout:10000});const db=pool;
    const loginMessages:{code:string;challengeId:string}[]=[];const candidateMessages:{code:string;challengeId:string}[]=[];
    const common={pool:db,policy:testPolicy,otpSecret:randomBytes(48).toString('hex'),fingerprintSecret:randomBytes(48).toString('hex'),
      whatsapp:{async send(){throw new Error('Test WA unavailable');}},adminAuth:testAuthOptions};
    const loginOtp=createVerificationService({...common,purpose:'login_mfa',email:{async send(m){loginMessages.push(m);}}});
    const verification=createVerificationService({...common,purpose:'registration',email:{async send(m){candidateMessages.push(m);}}});
    const auth=createLoginService({pool:db,otp:loginOtp,issuer:'isolated-registration-flow',secret:randomBytes(48).toString('hex'),rateSecret:randomBytes(48).toString('hex'),
      policy:{sessionSeconds:3600,pendingSeconds:300,freshMfaSeconds:300,windowSeconds:900,accountLimit:100,globalLimit:100,passwordMinLength:15}});
    const actors:{id:string;code:string;cookie:string}[]=[];
    for(let i=0;i<3;i++){
      const member=(await admin.query("INSERT INTO members(status) VALUES('Aktif') RETURNING id,member_code")).rows[0];
      const email=`flow-${i}@example.test`;const password='isolated-registration-password';
      await provisionLoginCredential(db,{memberId:member.id,email,password,enabled:true,contactVerificationRef:'synthetic-test-only'},15);
      if(i===2)await admin.query('INSERT INTO verification_superadmins(member_id,enabled) VALUES($1,true)',[member.id]);
      const login=await auth.login({email,password},null);let cookie=`${SESSION_COOKIE}=${login.cookie.value}`;
      if(i===2){const challenge=await auth.sendMfa(cookie);const code=loginMessages.at(-1)!.code;
        cookie=`${SESSION_COOKIE}=${(await auth.verifyMfa(cookie,{...challenge,code,rememberDevice:false})).cookie.value}`;}
      actors.push({id:member.id,code:member.member_code,cookie});
    }
    const [owner,other,sa]=actors;const codeSecret=randomBytes(48).toString('hex');
    await admin.query(`INSERT INTO pin_types(code,version,name,value_idr,enabled,configured_by)
      VALUES('test-equivalence',1,'Synthetic test PIN',1200,true,$1)`,[sa.id]);
    const purchases=createVoucherPurchaseService({pool:db,auth,codeSecret,payments:{async verify(notification){
      if(typeof notification!=='string')throw new Error('Test receipt required');
      return {provider:'isolated-test',eventRef:`test-${notification}`,transactionRef:`test-${notification}`,orderId:notification,amountIdr:'1200',currency:'IDR',status:'PAID'};
    }}});
    const group=await purchases.configureGroup(sa.cookie,{code:'TEST-ONLY',buyerRole:'Member',valueGroupRef:'test-equivalence',minimumVouchers:1,
      voucherQuantity:18,grossTotalIdr:'1200',rebateIdr:'0',enabled:true,reason:'Synthetic isolated test values, not production policy'});
    const order=await purchases.createOrder(owner.cookie,{groupId:group.id,idempotencyKey:'test-flow-purchase'});await purchases.confirmPayment(order.orderId);
    const wallet=await purchases.wallet(owner.cookie,{limit:100});const ids=wallet.vouchers.map(v=>v.voucherId);
    await admin.query("INSERT INTO packages(kind,code,name,is_active) VALUES('REGISTRATION','TEST-REG','Synthetic test product',true)");
    const registeredPackage=(await db.query("SELECT id FROM packages WHERE code='TEST-REG'")).rows[0].id;
    await admin.query(`INSERT INTO package_specs(package_id,version,sku_ref,contents,value_idr,product_type,configured_by)
      VALUES($1,1,'test-registration-sku','Synthetic physical test product',1200,'PHYSICAL',$2)`,[registeredPackage,sa.id]);
    await createRegistrationConfiguration(db,auth).write(sa.cookie,{kind:'mapping',packageId:registeredPackage,groupId:group.id,enabled:true,reason:'Synthetic matching value group for eligible product tests'});
    // Test-only switch exercises the generic trust adapter's failure path.
    // Financial provenance is tested below through the real PostgreSQL adapter.
    await admin.query('CREATE TABLE test_registration_blocks(voucher_id bigint PRIMARY KEY)');
    const trust:FlowTrust={consent:{version:'isolated-consent-v1',text:'Synthetic consent for isolated tests only.'},
      async defaultSponsor(){return other.code;},
      async assertPackageAndPayment(client,input){
        const blocked=await client.query('SELECT 1 FROM test_registration_blocks WHERE voucher_id=$1',[input.voucherId]);
        if(blocked.rowCount)throw new FlowError('UNAVAILABLE');
      }};
    const opts={pool:db,auth,wallet:purchases,verification:()=>verification,codeSecret,secret:randomBytes(48).toString('hex'),contextSeconds:900};
    const service=createRegistrationFlow({...opts,trust});const closed=createRegistrationFlow(opts);
    let activeService=service;
    const runtime=()=>({service:activeService,origin:'https://hepipro.test',contextSeconds:900});
    server=createServer(async(req,res)=>{
      try{
        const chunks:Buffer[]=[];for await(const chunk of req)chunks.push(Buffer.from(chunk));
        const headers=new Headers();for(const [key,value] of Object.entries(req.headers))if(value)headers.set(key,Array.isArray(value)?value.join(';'):value);
        const request=new Request(`https://hepipro.test${req.url}`,{method:req.method,headers,body:req.method==='POST'?Buffer.concat(chunks):undefined});
        const action=new URL(request.url).pathname.split('/').at(-1)!;
        const response=await handleRegistrationFlow(request,action,runtime);
        res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
      }catch{res.writeHead(500);res.end();}
    });
    await new Promise<void>(resolve=>server!.listen(0,'127.0.0.1',resolve));
    const address=server.address();assert.ok(address&&typeof address==='object');const base=`http://127.0.0.1:${address.port}`;
    const call=async(action:string,body?:unknown,cookie=owner.cookie,origin='https://hepipro.test')=>fetch(`${base}/${action}`,{
      method:body===undefined?'GET':'POST',headers:{cookie,origin,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
    const draft=(id:string,mode:'referral'|'member'='referral'):FlowDraft=>({mode,ref:other.code.toLowerCase(),voucherId:id,packageCode:'TEST-REG',
      email:`candidate-${id}@example.test`,recipient:{name:`Synthetic candidate ${id}`,phone:'+6281234567890',address:'Synthetic test street\nCity, postal area'}});
    async function start(d:FlowDraft){const response=await call('start',{draft:d});assert.equal(response.status,200);
      const set=response.headers.get('set-cookie')!;assert.match(set,/Secure; HttpOnly; SameSite=Strict/);
      return `${owner.cookie}; ${set.split(';')[0]}`;}
    async function proven(d:FlowDraft){let cookie=await start(d);const sent=await call('send',{draft:d},cookie);assert.equal(sent.status,200);
      cookie=`${owner.cookie}; ${sent.headers.get('set-cookie')!.split(';')[0]}`;const code=candidateMessages.at(-1)!.code;
      assert.equal((await call('verify',{draft:d,code},cookie)).status,200);return {cookie,code};}
    const count=async(table:string)=>(await admin.query(`SELECT count(*) AS n FROM ${table}`)).rows[0].n;
    const snapshot=async()=>{
      const result:string[]=[];
      for(const table of ['members','registrations','voucher_redemptions','consent_records','registration_verifications'])result.push(await count(table));
      return result;
    };

    await t.test('public referral never exposes sponsor VC; authenticated wallet belongs only to caller; member sponsor comes from session',async()=>{
      const anonymous=await (await call(`choices?ref=${other.code.toLowerCase()}`,undefined,'')).json();
      assert.equal(anonymous.sponsorCode,other.code);assert.deepEqual(anonymous.vouchers,[]);
      const own=await (await call(`choices?ref=${other.code}`)).json();assert.equal(own.vouchers.length,18);
      assert.equal(JSON.stringify(own).includes(wallet.vouchers[0].code!),false);
      const empty=await (await call(`choices?ref=${owner.code}`,undefined,other.cookie)).json();assert.deepEqual(empty.vouchers,[]);
      const member=await (await call(`choices?mode=member&ref=${other.code}`)).json();assert.equal(member.sponsorCode,owner.code);
      assert.equal((await call('choices?ref=HP999999')).status,422);
    });
    await t.test('no production trust, cross-site requests and browser owner/verified overrides fail before OTP/activation',async()=>{
      const d=draft(ids[0]);const before=candidateMessages.length;
      const request=new Request('https://hepipro.test/start',{method:'POST',headers:{origin:'https://hepipro.test','content-type':'application/json'},body:JSON.stringify({draft:d})});
      assert.equal((await handleRegistrationFlow(request,'start',()=>({...runtime(),service:closed}))).status,503);
      assert.equal((await call('start',{draft:d},owner.cookie,'https://evil.test')).status,403);
      assert.equal((await call('start',{draft:{...d,ownerId:other.id,verified:true}})).status,400);
      assert.equal(candidateMessages.length,before);assert.equal(await count('registrations'),'0');
    });
    await t.test('OTP-to-activation HTTP E2E is atomic and concurrent/repeated finish creates one member/redemption/shipment/consent',async()=>{
      const d=draft(ids[0]);const {cookie,code}=await proven(d);
      assert.equal((await call('verify',{draft:d,code},cookie)).status,422);
      const finished=await Promise.all([call('finish',{draft:d,accepted:true},cookie),call('finish',{draft:d,accepted:true},cookie)]);
      assert.deepEqual(finished.map(r=>r.status),[200,200]);const results=await Promise.all(finished.map(r=>r.json()));
      assert.equal(results[0].memberCode,results[1].memberCode);assert.equal(await count('registrations'),'1');
      for(const table of ['voucher_redemptions','order_shipments','registration_consents','consent_records'])assert.equal(await count(table),'1');
      const row=(await admin.query('SELECT m.status,m.sponsor_id,s.recipient_name,s.recipient_phone,s.recipient_address_snapshot FROM registrations r JOIN members m ON m.id=r.member_id JOIN order_shipments s ON s.order_id=r.order_id')).rows[0];
      assert.equal(row.status,'Aktif');assert.equal(row.sponsor_id,other.id);assert.equal(row.recipient_name,d.recipient.name);
      assert.equal(row.recipient_phone,d.recipient.phone);assert.equal(row.recipient_address_snapshot,d.recipient.address);
      assert.equal((await auth.authenticate(owner.cookie)).memberId,owner.id);
    });
    await t.test('candidate changes, fabricated context, another owner and absent consent/OTP cannot activate',async()=>{
      const d=draft(ids[1]);const cookie=await start(d);
      assert.equal((await call('finish',{draft:d,accepted:true},cookie)).status,422);
      assert.equal((await call('finish',{draft:d,accepted:false},cookie)).status,400);
      assert.equal((await call('send',{draft:{...d,email:'different@example.test'}},cookie)).status,409);
      assert.equal((await call('send',{draft:d},`${other.cookie}; ${cookie.split('; ')[1]}`)).status,403);
      assert.equal((await call('finish',{draft:d,accepted:true},`${owner.cookie}; __Host-hepipro-registration=fabricated`)).status,409);
      assert.equal(await count('registrations'),'1');
    });
    await t.test('manual request is Pending until authorized server approval; member-area activation uses logged-in sponsor',async()=>{
      const d=draft(ids[2],'member');const cookie=await start(d);
      assert.equal((await call('manual',{draft:d,reason:'Synthetic unavailable contact channel',evidenceRef:'test-only-evidence'},cookie)).status,200);
      assert.equal((await (await call('status',{draft:d},cookie)).json()).status,'Pending');
      assert.equal((await call('finish',{draft:d,accepted:true},cookie)).status,422);
      const request=(await admin.query("SELECT id FROM manual_verification_requests WHERE status='Pending'")).rows[0];
      await assert.rejects(verification.decideManual(signedTestMemberToken(owner.id,{aud:'hepipro-superadmin-verification',amr:['mfa']}),
        {requestId:request.id,decision:'Approved',reason:'Invalid actor test',evidenceRef:'test-only'}));
      await verification.decideManual(signedTestMemberToken(sa.id,{aud:'hepipro-superadmin-verification',amr:['mfa']}),
        {requestId:request.id,decision:'Approved',reason:'Synthetic evidence reviewed in isolated fixture',evidenceRef:'test-only-reviewed'});
      assert.equal((await (await call('status',{draft:d},cookie)).json()).status,'Verified');
      const result=await (await call('finish',{draft:d,accepted:true},cookie)).json();
      assert.equal((await admin.query('SELECT sponsor_id FROM members WHERE member_code=$1',[result.memberCode])).rows[0].sponsor_id,owner.id);
    });
    await t.test('rejected manual request is shown as Rejected and never activates a member',async()=>{
      const d=draft(ids[6]);const cookie=await start(d);
      assert.equal((await call('manual',{draft:d,reason:'Synthetic request to reject',evidenceRef:'test-rejection-only'},cookie)).status,200);
      const request=(await admin.query("SELECT id FROM manual_verification_requests WHERE status='Pending'")).rows[0];
      await verification.decideManual(signedTestMemberToken(sa.id,{aud:'hepipro-superadmin-verification',amr:['mfa']}),
        {requestId:request.id,decision:'Rejected',reason:'Synthetic evidence insufficient',evidenceRef:'test-only-reviewed'});
      assert.equal((await (await call('status',{draft:d},cookie)).json()).status,'Rejected');
      assert.equal((await call('finish',{draft:d,accepted:true},cookie)).status,422);
    });
    await t.test('changed ownership, unavailable trust adapter and inactive sponsor are rechecked at finish',async()=>{
      const d=draft(ids[3]);const {cookie}=await proven(d);
      await transferVouchers(db,{senderMemberId:owner.id,recipientMemberId:other.id,voucherIds:[d.voucherId],idempotencyKey:'flow-test-transfer'});
      assert.equal((await call('finish',{draft:d,accepted:true},cookie)).status,403);
      const second=draft(ids[4]);const provenSecond=await proven(second);
      await admin.query('INSERT INTO test_registration_blocks VALUES($1)',[second.voucherId]);
      assert.equal((await call('finish',{draft:second,accepted:true},provenSecond.cookie)).status,503);
      await admin.query('DELETE FROM test_registration_blocks WHERE voucher_id=$1',[second.voucherId]);
      await admin.query("UPDATE members SET status='Nonaktif' WHERE id=$1",[other.id]);
      assert.equal((await call('finish',{draft:second,accepted:true},provenSecond.cookie)).status,422);
      await admin.query("UPDATE members SET status='Aktif' WHERE id=$1",[other.id]);
      assert.equal(await count('registrations'),'2');
    });
    await t.test('shipment failure rolls back consent, member, redemption and contact-proof consumption; same retry succeeds',async()=>{
      const d=draft(ids[5]);const {cookie}=await proven(d);
      const before=await snapshot();
      await admin.query("CREATE FUNCTION fail_flow_shipment() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'isolated failure'; END$$; CREATE TRIGGER fail_flow_shipment BEFORE INSERT ON order_shipments FOR EACH ROW EXECUTE FUNCTION fail_flow_shipment()");
      assert.equal((await call('finish',{draft:d,accepted:true},cookie)).status,503);
      assert.deepEqual(await snapshot(),before);
      await admin.query('DROP TRIGGER fail_flow_shipment ON order_shipments; DROP FUNCTION fail_flow_shipment()');
      assert.equal((await call('finish',{draft:d,accepted:true},cookie)).status,200);
    });
    await t.test('official documents require Superadmin/MFA and audit; paid VC rule is fixed server-side',async()=>{
      const config=createRegistrationConfiguration(db,auth);
      assert.equal(await loadRegistrationTrust(db),undefined);
      const document={kind:'consent',version:'TEST-TERMS-1',body:'SYNTHETIC TEST TERMS ONLY',privacyVersion:'TEST-PRIVACY-1',
        privacyBody:'SYNTHETIC PRIVACY ONLY',title:'Synthetic test terms title',privacyTitle:'Synthetic test privacy title',
        status:'Published',approved:true,sourceRef:'isolated-test-fixture',reason:'No official wording used in test'};
      await assert.rejects(config.write(owner.cookie,document));
      const sid=sa.cookie.split('=')[1].split('.')[0];await admin.query("UPDATE auth_sessions SET mfa_verified_at=clock_timestamp()-interval '10 minutes' WHERE id=$1",[sid]);
      await assert.rejects(config.write(sa.cookie,document));await admin.query('UPDATE auth_sessions SET mfa_verified_at=clock_timestamp() WHERE id=$1',[sid]);
      const saved=await config.write(sa.cookie,document);
      await assert.rejects(config.write(sa.cookie,document));
      await assert.rejects(config.write(sa.cookie,{kind:'settings',documentId:saved.id,defaultSponsorCode:other.code,paymentRule:'SEPARATE_PACKAGE_EVIDENCE',enabled:true,reason:'Obsolete separate payment rejected'}));
      await config.write(sa.cookie,{kind:'settings',documentId:saved.id,defaultSponsorCode:other.code,enabled:false,reason:'Synthetic unpublished documents'});
      assert.equal(await loadRegistrationTrust(db),undefined);
      await config.write(sa.cookie,{kind:'settings',documentId:saved.id,defaultSponsorCode:other.code,enabled:true,reason:'Synthetic publication of approved test documents'});
      const pkg=(await admin.query("SELECT id FROM packages WHERE code='TEST-REG'")).rows[0];
      await config.write(sa.cookie,{kind:'mapping',packageId:pkg.id,groupId:group.id,enabled:true,reason:'Synthetic package equivalence'});
      assert.ok(await loadRegistrationTrust(db));
      assert.equal((await config.read(sa.cookie)).documents.length,1);
      assert.equal((await config.read(sa.cookie)).settings.payment_rule,'PAID_VC_PACKAGE');
      assert.equal(await count('registration_configuration_audit'),'5');
      await assert.rejects(admin.query("UPDATE registration_consent_documents SET body='tampered'"));
      await assert.rejects(admin.query(await readFile(path.join(dir,'0013_registration_readiness.down.sql'),'utf8')));await admin.query('ROLLBACK');
    });
    await t.test('Draft editing and approved publication retain audited snapshots; drafts stay private and cannot be selected for registration',async()=>{
      const config=createRegistrationConfiguration(db,auth);
      const before=await config.read(sa.cookie);const effective=await readPublishedRegistrationDocument(db);assert.ok(effective);
      const draftDocument={kind:'consent',title:'Synthetic draft title',version:'TEST-DRAFT-2',body:'Synthetic draft body only',
        privacyTitle:'Synthetic draft privacy title',privacyVersion:'TEST-DRAFT-PRIVACY-2',privacyBody:'Synthetic draft privacy only',
        status:'Draft',approved:false,sourceRef:'',reason:'Synthetic draft test, no real legal text'};
      const saved=await config.write(sa.cookie,draftDocument);
      assert.equal((await readPublishedRegistrationDocument(db))!.id,effective.id);
      await assert.rejects(config.write(sa.cookie,{kind:'settings',documentId:saved.id,defaultSponsorCode:other.code,enabled:true,reason:'Draft must not be effective'}));
      await config.write(sa.cookie,{...draftDocument,documentId:saved.id,body:'Synthetic edited draft body'});
      const snapshots=(await admin.query('SELECT document_snapshot FROM registration_configuration_audit WHERE document_id=$1 ORDER BY id',[saved.id])).rows;
      assert.equal(snapshots.length,2);assert.equal(snapshots[0].document_snapshot.body,draftDocument.body);
      assert.equal(snapshots[1].document_snapshot.body,'Synthetic edited draft body');
      await assert.rejects(config.write(sa.cookie,{...draftDocument,documentId:saved.id,status:'Published',approved:false,sourceRef:'synthetic-approval-reference'}));
      await assert.rejects(config.write(sa.cookie,{...draftDocument,documentId:saved.id,status:'Published',approved:true,sourceRef:''}));
      const beforePublication=Date.now();
      await config.write(sa.cookie,{...draftDocument,documentId:saved.id,status:'Published',approved:true,sourceRef:'synthetic-approval-reference'});
      const published=(await admin.query('SELECT * FROM registration_consent_documents WHERE id=$1',[saved.id])).rows[0];
      assert.equal(published.status,'Published');assert.equal(published.published_by,sa.id);
      assert.ok(published.published_at.getTime()>=beforePublication-1000&&published.published_at.getTime()<=Date.now()+1000);
      await assert.rejects(config.write(sa.cookie,{...draftDocument,documentId:saved.id}));
      await assert.rejects(config.write(sa.cookie,{...draftDocument,version:'TEST-TERMS-CONFLICT',privacyBody:'Changed body without changing privacy version',
        status:'Published',approved:true,sourceRef:'synthetic-reference'}));
      await config.write(sa.cookie,{kind:'settings',documentId:saved.id,defaultSponsorCode:other.code,enabled:true,reason:'Synthetic new document selection'});
      assert.equal((await readPublishedRegistrationDocument(db))!.id,saved.id);
      assert.equal((await loadRegistrationTrust(db))!.consent.version,draftDocument.version);
      await config.write(sa.cookie,{kind:'settings',documentId:before.settings.consent_document_id,defaultSponsorCode:other.code,enabled:true,reason:'Restore synthetic registration vector'});
      assert.equal((await loadRegistrationTrust(db))!.consent.version,'TEST-TERMS-1');
      await assert.rejects(admin.query(await readFile(path.join(dir,'0014_registration_document_publication.down.sql'),'utf8')));await admin.query('ROLLBACK');
    });
    await t.test('public candidate without account uses owner permission, verified VC receipt and own confirmation; one click records both legal versions',async(subtest)=>{
      const trust=await loadRegistrationTrust(db);assert.ok(trust);
      const grants=createVoucherGrantService({pool:db,auth,secret:opts.secret,lifetimeSeconds:900});
      const confirmations:{email:string;token:string}[]=[];
      const publicFlow=createRegistrationFlow({...opts,trust,requireCandidateConfirmation:true,
        async authorizeCandidate(cookie,voucherId,email){return (await grants.create(cookie,{voucherId,email})).authorization;},
        async sendConfirmation(email,token){confirmations.push({email,token});}});
      const d=draft(ids[7]);
      await assert.rejects(publicFlow.start(null,d,wallet.vouchers[7].code!),/Unauthorized/);
      const grant=await grants.create(owner.cookie,{voucherId:d.voucherId,email:d.email});
      await assert.rejects(publicFlow.grantChoices(grant.authorization,'wrong@example.test',other.code));
      const choices=await publicFlow.grantChoices(grant.authorization,d.email,other.code);
      assert.equal(choices.vouchers.length,1);assert.equal(choices.packages.length,1);assert.equal(choices.authenticated,false);
      const sponsorToken=await publicFlow.start(null,d,grant.authorization);
      await assert.rejects(publicFlow.finish(null,sponsorToken,d,true));
      const resume=await publicFlow.resume(confirmations.at(-1)!.token);
      assert.equal(resume.draft.email,d.email);assert.equal(confirmations.at(-1)!.email,d.email);
      const sent=await publicFlow.verify(null,resume.token,d,'send',{});assert.ok('token' in sent);
      const paymentsBefore=await count('payments');const consentsBefore=BigInt(await count('consent_records'));
      const parallel=await Promise.allSettled([publicFlow.complete(null,sent.token!,d,candidateMessages.at(-1)!.code),publicFlow.complete(null,sent.token!,d,candidateMessages.at(-1)!.code)]);
      const result=parallel.find(r=>r.status==='fulfilled');assert.ok(result?.status==='fulfilled');
      const retry=await publicFlow.complete(null,sent.token!,d,'');
      assert.equal(result.value.registrationId,retry.registrationId);assert.equal(await count('payments'),paymentsBefore);
      assert.equal(BigInt(await count('consent_records')),consentsBefore+BigInt(2));
      const accepted=(await admin.query("SELECT consent_version,accepted_at FROM consent_records WHERE consent_version IN ('TEST-TERMS-1','TEST-PRIVACY-1')")).rows;
      assert.equal(accepted.length,2);assert.ok(accepted.every(row=>row.accepted_at instanceof Date));
      assert.equal((await grants.list(owner.cookie)).find(g=>g.id===grant.id)?.status,'Used');
      await assert.rejects(publicFlow.start(null,d,grant.authorization));
      const memberDraft=draft(ids[11],'member');memberDraft.ref='';
      await publicFlow.start(owner.cookie,memberDraft);
      const memberResumed=await publicFlow.resume(confirmations.at(-1)!.token);
      assert.equal(memberResumed.choices.sponsorCode,owner.code);
      await subtest.test('Chromium: public referral candidate completes real UI with one activation button and no consent checkbox',{
        skip:!process.env.HEPIPRO_BROWSER_APP_URL,
      },async()=>{
        const modulePath=process.env.HEPIPRO_PLAYWRIGHT_MODULE!;
        const {chromium}=await import(modulePath);
        const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
        const browserContext=await browser.newContext({viewport:{width:390,height:844}});
        activeService=publicFlow;
        try{
          const browserDraft=draft(ids[10]);const permission=await grants.create(owner.cookie,{voucherId:browserDraft.voucherId,email:browserDraft.email});
          const publicCookie=await publicFlow.start(null,browserDraft,permission.authorization);
          await assert.rejects(publicFlow.finish(null,publicCookie,browserDraft,true));
          const confirmation=confirmations.at(-1)!.token;
          await browserContext.route('https://hepipro.test/**',async(route:{request:()=>{url:()=>string};fetch:(opts:unknown)=>Promise<unknown>;fulfill:(opts:unknown)=>Promise<void>})=>{
            const requested=new URL(route.request().url());
            const target=requested.pathname.startsWith('/v1/registration-flow/')?base:process.env.HEPIPRO_BROWSER_APP_URL!;
            const response=await route.fetch({url:target+requested.pathname+requested.search});
            await route.fulfill({response});
          });
          const page=await browserContext.newPage();const errors:string[]=[];page.on('pageerror',()=>errors.push('browser-script-error'));
          await page.goto(`https://hepipro.test/register?ref=${other.code}#confirm=${confirmation}`);
          await page.getByRole('heading',{name:'Konfirmasi pendaftaran Anda',exact:true}).waitFor();
          assert.equal(await page.locator('input[type=checkbox]').count(),0);
          assert.equal(await page.getByRole('button',{name:'Daftar & Aktifkan',exact:true}).count(),1);
          assert.equal(await page.getByRole('link',{name:'Syarat Keanggotaan',exact:true}).count(),1);
          assert.equal(await page.getByRole('link',{name:'Kebijakan Privasi',exact:true}).count(),1);
          assert.equal(new URL(page.url()).hash,'');
          await page.getByRole('button',{name:'Kirim OTP Email',exact:true}).click();
          await page.getByRole('status').filter({hasText:'OTP diterima server Email'}).waitFor();
          await page.getByLabel('Kode OTP Email',{exact:true}).fill(candidateMessages.at(-1)!.code);
          const before=await count('registrations');
          await page.getByRole('button',{name:'Daftar & Aktifkan',exact:true}).click();
          await page.getByRole('heading',{name:/Member HP[0-9]+ aktif/}).waitFor();
          assert.equal(BigInt(await count('registrations')),BigInt(before)+BigInt(1));
          assert.equal(errors.length,0);
          for(const width of [320,390,768,1440]){
            await page.setViewportSize({width,height:900});
            assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
          }
        }finally{activeService=service;await browserContext.close();await browser.close();}
      });
    });
    await t.test('transferred paid VC redeems one matching product using its original receipt, with no second payment',async()=>{
      const trust=await loadRegistrationTrust(db);assert.ok(trust);
      const grants=createVoucherGrantService({pool:db,auth,secret:opts.secret,lifetimeSeconds:900});
      const confirmations:string[]=[];
      const flow=createRegistrationFlow({...opts,trust,requireCandidateConfirmation:true,async sendConfirmation(_email,token){confirmations.push(token);}});
      const d=draft(ids[12]);
      const oldGrant=await grants.create(owner.cookie,{voucherId:d.voucherId,email:d.email});
      const source=(await admin.query('SELECT payment_id,order_id FROM voucher_purchase_issuances WHERE voucher_id=$1',[d.voucherId])).rows[0];
      await transferVouchers(db,{senderMemberId:owner.id,recipientMemberId:other.id,voucherIds:[d.voucherId],idempotencyKey:'paid-vc-new-owner'});
      await assert.rejects(flow.grantChoices(oldGrant.authorization,d.email,d.ref));
      await assert.rejects(trust.assertPackageAndPayment(admin as never,{voucherId:d.voucherId,packageCode:d.packageCode,ownerId:owner.id}));
      const permission=await grants.create(other.cookie,{voucherId:d.voucherId,email:d.email});
      await flow.start(null,d,permission.authorization);
      const resumed=await flow.resume(confirmations.at(-1)!);
      const sent=await flow.verify(null,resumed.token,d,'send',{});assert.ok(sent.token);
      const before=await count('payments');
      const result=await flow.complete(null,sent.token,d,candidateMessages.at(-1)!.code);
      const retry=await flow.complete(null,sent.token,d,'');assert.equal(result.registrationId,retry.registrationId);
      assert.equal(await count('payments'),before);
      assert.deepEqual((await admin.query('SELECT payment_id,order_id FROM voucher_purchase_issuances WHERE voucher_id=$1',[d.voucherId])).rows[0],source);
      const row=(await admin.query(`SELECT r.order_id,m.status,v.owner_member_id,s.recipient_name,s.recipient_address_snapshot
        FROM registrations r JOIN members m ON m.id=r.member_id JOIN voucher_redemptions v ON v.registration_id=r.id
        JOIN order_shipments s ON s.order_id=r.order_id WHERE r.id=$1`,[result.registrationId])).rows[0];
      assert.equal(row.status,'Aktif');assert.equal(row.owner_member_id,other.id);
      assert.equal(row.recipient_name,d.recipient.name);assert.equal(row.recipient_address_snapshot,d.recipient.address);
      assert.notEqual(row.order_id,source.order_id);
      assert.equal((await admin.query('SELECT count(*) AS n FROM order_shipments WHERE voucher_id=$1',[d.voucherId])).rows[0].n,'1');
    });
    await t.test('timestamp-only VC, missing/mismatched receipt event, wrong amount and wrong value group never authorize registration',async()=>{
      const trust=await loadRegistrationTrust(db);assert.ok(trust);
      const forged=(await admin.query('INSERT INTO vouchers(code_hash,payment_confirmed_at) VALUES($1,clock_timestamp()) RETURNING id',[sha256('synthetic-unproven-vc')])).rows[0];
      await admin.query('INSERT INTO voucher_ownerships(voucher_id,owner_member_id,verification_ref) VALUES($1,$2,$3)',[forged.id,owner.id,'synthetic-owner-only-not-payment']);
      await assert.rejects(trust.assertPackageAndPayment(admin as never,{voucherId:forged.id,packageCode:'TEST-REG',ownerId:owner.id}));
      await admin.query("INSERT INTO packages(kind,code,name,is_active) VALUES('REGISTRATION','WRONG-GROUP','Synthetic unmatched',true)");
      await assert.rejects(trust.assertPackageAndPayment(admin as never,{voucherId:ids[13],packageCode:'WRONG-GROUP',ownerId:owner.id}));
      const checks=[
        "DELETE FROM payment_events WHERE payment_id=(SELECT payment_id FROM voucher_purchase_issuances WHERE voucher_id=$1)",
        "UPDATE payment_events SET provider='synthetic-mismatched-source' WHERE payment_id=(SELECT payment_id FROM voucher_purchase_issuances WHERE voucher_id=$1)",
        "UPDATE payments SET amount_idr=1 WHERE id=(SELECT payment_id FROM voucher_purchase_issuances WHERE voucher_id=$1)",
        "UPDATE orders SET status='payment_pending' WHERE id=(SELECT order_id FROM voucher_purchase_issuances WHERE voucher_id=$1)",
      ];
      const before=await count('registrations');
      for(const mutation of checks){
        // Corrupt only disposable test records, and always restore both data and
        // trigger protection via ROLLBACK. Never used by application code.
        await admin.query('BEGIN');
        try{
          await admin.query('ALTER TABLE payment_events DISABLE TRIGGER immutable_voucher_purchase; ALTER TABLE payments DISABLE TRIGGER immutable_voucher_purchase; ALTER TABLE orders DISABLE TRIGGER orders_voucher_purchase_guard');
          await admin.query(mutation,[ids[13]]);
          await assert.rejects(trust.assertPackageAndPayment(admin as never,{voucherId:ids[13],packageCode:'TEST-REG',ownerId:owner.id}));
        }finally{await admin.query('ROLLBACK');}
      }
      assert.equal(await count('registrations'),before);
      await trust.assertPackageAndPayment(admin as never,{voucherId:ids[13],packageCode:'TEST-REG',ownerId:owner.id});
    });
    await t.test('paid VC product redemption rolls back consent, member, ownership grant and shipment atomically on failure',async()=>{
      const trust=await loadRegistrationTrust(db);assert.ok(trust);
      const grants=createVoucherGrantService({pool:db,auth,secret:opts.secret,lifetimeSeconds:900});
      let confirmation='';const flow=createRegistrationFlow({...opts,trust,requireCandidateConfirmation:true,async sendConfirmation(_email,token){confirmation=token;}});
      const d=draft(ids[14]);const permission=await grants.create(owner.cookie,{voucherId:d.voucherId,email:d.email});
      await flow.start(null,d,permission.authorization);const resumed=await flow.resume(confirmation);
      const sent=await flow.verify(null,resumed.token,d,'send',{});assert.ok(sent.token);
      await flow.verify(null,sent.token,d,'verify',{code:candidateMessages.at(-1)!.code});
      const before=await snapshot();const payments=await count('payments');
      await admin.query("CREATE FUNCTION fail_paid_vc_shipment() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'isolated shipment failure'; END$$; CREATE TRIGGER fail_paid_vc_shipment BEFORE INSERT ON order_shipments FOR EACH ROW EXECUTE FUNCTION fail_paid_vc_shipment()");
      try{await assert.rejects(flow.complete(null,sent.token,d,''));assert.deepEqual(await snapshot(),before);
        assert.equal((await grants.list(owner.cookie)).find(g=>g.id===permission.id).status,'Available');}
      finally{await admin.query('DROP TRIGGER fail_paid_vc_shipment ON order_shipments; DROP FUNCTION fail_paid_vc_shipment()');}
      await flow.complete(null,sent.token,d,'');assert.equal(await count('payments'),payments);
    });
    await t.test('O-009: real flow, approved active plan, product receipts, atomicity and no double commission',async t=>{
      const trusted=await loadRegistrationTrust(db);assert.ok(trusted);
      const plans=createPlanRegistry(auth),products=createProductSales(db);
      const grants=createVoucherGrantService({pool:db,auth,secret:opts.secret,lifetimeSeconds:900});
      let confirmation='';
      const flow=createRegistrationFlow({...opts,trust:trusted,requireCandidateConfirmation:true,async sendConfirmation(_email,token){confirmation=token;}});
      async function prepare(d:FlowDraft){
        const permission=await grants.create(owner.cookie,{voucherId:d.voucherId,email:d.email});
        await flow.start(null,d,permission.authorization);const resumed=await flow.resume(confirmation);
        const sent=await flow.verify(null,resumed.token,d,'send',{});assert.ok(sent.token);
        await flow.verify(null,sent.token,d,'verify',{code:candidateMessages.at(-1)!.code});
        return {d,token:sent.token,permission};
      }
      const configure=async(packageId:string,expectedVersion:number|null,rates:Record<string,unknown>)=>auth.withSession(sa.cookie,(client,actor)=>configureCommissions(client,actor,{action:'commissionConfig',packageId,expectedVersion,rates,reason:'Synthetic isolated O-009 configuration'}));
      const regRates={hsFirst5:'11',hs6plus:'17',hg:Array(10).fill('2'),hsu:'3'};
      const config=await configure(registeredPackage,null,regRates);
      const approved=(packageId:string,configId:string,expectedVersion:number|null,skuRef='synthetic-official-product'):ApprovedPlanRecord=>({packageId,configId,expectedVersion,skuRef,productType:'PHYSICAL',ruleVersion:'PRD-v0.4-Q5',documentRef:'SYNTHETIC-TEST-DOCUMENT-ONLY',documentSha256:'b'.repeat(64),businessApprovalRef:'synthetic-business-signoff',financeApprovalRef:'synthetic-finance-signoff',skuApprovalRef:'synthetic-SKU-signoff',enabled:true,officiallyApproved:true,reason:'Synthetic approved evidence, never production policy'});
      const saleFor=async(registrationId:string)=>(await admin.query('SELECT c.* FROM commission_runs c JOIN registrations r ON r.order_id=c.order_id WHERE r.id=$1',[registrationId])).rows[0];
      let noPlan!:Awaited<ReturnType<typeof prepare>>,noPlanId!:string,registered!:Awaited<ReturnType<typeof flow.finish>>;
      await t.test('positive configuration without an official active plan never creates commission; no later backfill',async()=>{
        noPlan=await prepare(draft(ids[15]));const result=await flow.finish(null,noPlan.token,noPlan.d,true);noPlanId=result.registrationId;
        const run=await saleFor(result.registrationId);assert.equal(run.state,'NO_ACTIVE_PLAN');assert.equal(run.plan_release_id,null);assert.deepEqual(run.allocation_snapshot,[]);
        assert.ok((await admin.query('SELECT 1 FROM commission_closings WHERE registration_id=$1',[result.registrationId])).rowCount);
        await assert.rejects(plans.recordApproved(owner.cookie,approved(registeredPackage,config.id,null)));
        await assert.rejects(plans.recordApproved(sa.cookie,{...approved(registeredPackage,config.id,null),officiallyApproved:false} as never));
      });
      const released=await plans.recordApproved(sa.cookie,approved(registeredPackage,config.id,null));
      await t.test('one redeemed paid VC activates one member, shipment and commission in the application transaction',async()=>{
        const prepared=await prepare(draft(ids[16]));const payments=await count('payments');
        const results=await Promise.all([flow.finish(null,prepared.token,prepared.d,true),flow.finish(null,prepared.token,prepared.d,true)]);
        assert.equal(results.filter(r=>r.replayed).length,1);registered=results[0];
        const run=await saleFor(registered.registrationId);assert.equal(run.state,'ALLOCATED');assert.equal(run.plan_release_id,released.id);assert.equal(run.registration_config_id,config.id);
        assert.ok(run.allocation_snapshot.length);assert.equal(await count('payments'),payments);
        const shipment=(await admin.query('SELECT s.* FROM order_shipments s JOIN registrations r ON r.order_id=s.order_id WHERE r.id=$1',[registered.registrationId])).rows[0];
        const allocations=await count('commission_allocations');
        for(const status of ['Diproses','Dikirim','Selesai']){
          await admin.query("UPDATE order_shipments SET status=$2,courier='Synthetic courier',tracking_number='SYNTHETIC-ONLY',changed_by_ref='synthetic-test' WHERE order_id=$1",[shipment.order_id,status]);
          assert.equal((await products.engine.process(shipment.order_id)).replayed,true);assert.equal(await count('commission_allocations'),allocations);
        }
        assert.equal((await flow.finish(null,noPlan.token,noPlan.d,true)).replayed,true);
        assert.equal((await saleFor(noPlanId)).state,'NO_ACTIVE_PLAN');
      });
      await t.test('failed commission rolls back activation/redeem/consent/shipment; retry uses active release, not the newer draft rates',async()=>{
        await configure(registeredPackage,1,{...regRates,hsFirst5:'777',hs6plus:'999'});
        const prepared=await prepare(draft(ids[17]));const before=await snapshot();
        const tracked=async()=>({events:await count('product_sale_events'),runs:await count('commission_runs'),allocations:await count('commission_allocations'),closings:await count('commission_closings'),proofs:await count('registration_verifications')});
        const financial=await tracked();
        await admin.query("CREATE FUNCTION fail_eligible_allocation() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'Synthetic commission failure';END$$; CREATE TRIGGER fail_eligible_allocation BEFORE INSERT ON commission_allocations FOR EACH ROW EXECUTE FUNCTION fail_eligible_allocation()");
        try{await assert.rejects(flow.finish(null,prepared.token,prepared.d,true));assert.deepEqual(await snapshot(),before);assert.deepEqual(await tracked(),financial);assert.equal((await grants.list(owner.cookie)).find(g=>g.id===prepared.permission.id).status,'Available');}
        finally{await admin.query('DROP TRIGGER fail_eligible_allocation ON commission_allocations;DROP FUNCTION fail_eligible_allocation()');}
        const result=await flow.finish(null,prepared.token,prepared.d,true);const run=await saleFor(result.registrationId);
        assert.equal(run.registration_config_id,config.id);assert.equal(run.plan_release_id,released.id);
        assert.ok(run.allocation_snapshot.every((a:{amountIdr:string})=>!['777','999'].includes(a.amountIdr)));
        await assert.rejects(admin.query('DELETE FROM commission_allocations WHERE order_id=$1',[run.order_id]));
      });
      // Existing verified VC purchase/transfer remain non-commission events.
      const beforeBuy=await count('commission_runs');
      const more=await purchases.createOrder(owner.cookie,{groupId:group.id,idempotencyKey:'o009-additional-test-stock'});await purchases.confirmPayment(more.orderId);
      assert.equal(await count('commission_runs'),beforeBuy);
      const extra={voucherId:(await admin.query('SELECT voucher_id FROM voucher_purchase_issuances WHERE order_id=$1 ORDER BY ordinal LIMIT 1',[more.orderId])).rows[0].voucher_id as string};
      const beforeTransfer=await count('commission_runs');
      await transferVouchers(db,{senderMemberId:owner.id,recipientMemberId:other.id,voucherIds:[extra.voucherId],idempotencyKey:'o009-test-transfer'});
      await transferVouchers(db,{senderMemberId:other.id,recipientMemberId:owner.id,voucherIds:[extra.voucherId],idempotencyKey:'o009-test-transfer-back'});
      assert.equal(await count('commission_runs'),beforeTransfer);
      const childDraft={...draft(extra.voucherId),ref:registered.memberCode};const ready=await prepare(childDraft);const child=await flow.finish(null,ready.token,ready.d,true);
      const childId=(await admin.query('SELECT member_id FROM registrations WHERE id=$1',[child.registrationId])).rows[0].member_id;
      const roPackage=(await admin.query("INSERT INTO packages(kind,code,name,is_active) VALUES('RO','O009-RO','Synthetic RO product',true) RETURNING id")).rows[0].id;
      const roConfig=await configure(roPackage,null,{hsRo:'19',hg:Array(10).fill('2'),hsu:'7'});
      const receipts=new Map<string,VerifiedCompanyPayment>();
      const settled=createProductSales(db,{async verify(input){if(typeof input!=='string'||!receipts.has(input))throw new Error('Synthetic test receipt absent');return receipts.get(input)!;}});
      async function ro(){
        const order=(await admin.query("INSERT INTO orders(member_id,package_id,kind,status) VALUES($1,$2,'RO','created') RETURNING id",[childId,roPackage])).rows[0].id;
        await admin.query("INSERT INTO order_items(order_id,sku_ref,quantity,line_total_idr,product_type_snapshot) VALUES($1,'synthetic-ro-SKU',1,333,'PHYSICAL')",[order]);
        receipts.set(order,{provider:'synthetic-ro-provider',orderId:order,eventRef:`ro-event-${order}`,transactionRef:`ro-transaction-${order}`,amountIdr:'333',currency:'IDR',status:'PAID'});return order as string;
      }
      const beforeCounters=(await admin.query('SELECT * FROM member_closing_totals ORDER BY member_id')).rows;
      const positions=await count('hsu_matrix_positions');
      await t.test('RO requires a trusted paid receipt; no plan is non-accrual, active-at-sale plan works even for an older order',async()=>{
        const missing=await ro();await assert.rejects(products.confirmRepeatOrderPayment({orderId:missing,paid:true}));
        await admin.query("UPDATE orders SET status='paid' WHERE id=$1",[missing]);await assert.rejects(products.engine.process(missing),{code:'INELIGIBLE_SOURCE'});await admin.query("UPDATE orders SET status='created' WHERE id=$1",[missing]);
        assert.deepEqual((await settled.confirmRepeatOrderPayment(missing)).allocations,[]);
        const oldOrder=await ro();
        const release=await plans.recordApproved(sa.cookie,approved(roPackage,roConfig.id,null,'synthetic-ro-SKU'));
        const results=await Promise.all([settled.confirmRepeatOrderPayment(oldOrder),settled.confirmRepeatOrderPayment(oldOrder)]);
        assert.equal(results.filter(r=>r.replayed).length,1);assert.equal(results[0].allocations.find(a=>a.kind==='HS')?.amountIdr,'19');assert.equal(results[0].allocations.find(a=>a.kind==='HSU')?.amountIdr,'7');
        assert.equal((await admin.query('SELECT plan_release_id FROM commission_runs WHERE order_id=$1',[oldOrder])).rows[0].plan_release_id,release.id);
        assert.deepEqual((await admin.query('SELECT * FROM member_closing_totals ORDER BY member_id')).rows,beforeCounters);assert.equal(await count('hsu_matrix_positions'),positions);
        await assert.rejects(admin.query('UPDATE ro_payment_receipts SET amount_idr=1 WHERE order_id=$1',[oldOrder]));
        await assert.rejects(admin.query('UPDATE order_items SET line_total_idr=1 WHERE order_id=$1',[oldOrder]));
        await assert.rejects(admin.query("INSERT INTO order_items(order_id,sku_ref,quantity,line_total_idr) VALUES($1,'tamper',1,1)",[oldOrder]));
      });
      await t.test('RO commission failure rolls back paid status/receipt; reused VC receipt rejected; deactivation preserves history',async()=>{
        const order=await ro();await admin.query("CREATE FUNCTION fail_ro_allocation() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'Synthetic RO allocation failure';END$$; CREATE TRIGGER fail_ro_allocation BEFORE INSERT ON commission_allocations FOR EACH ROW EXECUTE FUNCTION fail_ro_allocation()");
        try{await assert.rejects(settled.confirmRepeatOrderPayment(order));assert.equal((await admin.query('SELECT status FROM orders WHERE id=$1',[order])).rows[0].status,'created');assert.equal((await admin.query('SELECT count(*) FROM ro_payment_receipts WHERE order_id=$1',[order])).rows[0].count,'0');}
        finally{await admin.query('DROP TRIGGER fail_ro_allocation ON commission_allocations;DROP FUNCTION fail_ro_allocation()');}
        await settled.confirmRepeatOrderPayment(order);
        const duplicate=await ro();const vc=(await admin.query('SELECT p.*,e.event_ref FROM payments p JOIN payment_events e ON e.payment_id=p.id LIMIT 1')).rows[0];
        receipts.set(duplicate,{...receipts.get(duplicate)!,provider:vc.provider,transactionRef:vc.transaction_ref,eventRef:vc.event_ref});
        await assert.rejects(settled.confirmRepeatOrderPayment(duplicate));assert.equal((await admin.query('SELECT status FROM orders WHERE id=$1',[duplicate])).rows[0].status,'created');
        const before=await count('commission_allocations');await plans.recordApproved(sa.cookie,{...approved(roPackage,roConfig.id,1,'synthetic-ro-SKU'),enabled:false});
        assert.deepEqual((await settled.confirmRepeatOrderPayment(await ro())).allocations,[]);assert.equal(await count('commission_allocations'),before);
        assert.equal((await settled.confirmRepeatOrderPayment(order)).replayed,true);
        await assert.rejects(admin.query('DELETE FROM commission_plan_releases'));
        await assert.rejects(admin.query('DELETE FROM product_sale_events'));
      });
    });
    await t.test('owner grants fail after expiry, revoke, transfer and package mismatch; policy change invalidates pending context',async()=>{
      const trust=await loadRegistrationTrust(db);assert.ok(trust);
      const grants=createVoucherGrantService({pool:db,auth,secret:opts.secret,lifetimeSeconds:900});
      const f=createRegistrationFlow({...opts,trust});const d=draft(ids[8]);
      const grant=await grants.create(owner.cookie,{voucherId:d.voucherId,email:d.email});
      const token=await f.start(null,d,grant.authorization);
      await grants.revoke(owner.cookie,grant.id);await assert.rejects(f.grantChoices(grant.authorization,d.email,other.code));
      const next=await grants.create(owner.cookie,{voucherId:d.voucherId,email:d.email});
      await transferVouchers(db,{senderMemberId:owner.id,recipientMemberId:other.id,voucherIds:[d.voucherId],idempotencyKey:'new-flow-transfer'});
      await assert.rejects(f.grantChoices(next.authorization,d.email,other.code));
      await transferVouchers(db,{senderMemberId:other.id,recipientMemberId:owner.id,voucherIds:[d.voucherId],idempotencyKey:'new-flow-return-transfer'});
      await assert.rejects(f.grantChoices(next.authorization,d.email,other.code));
      await assert.rejects(trust.assertPackageAndPayment(admin as never,{voucherId:ids[9],packageCode:'MISSING',ownerId:owner.id}));
      const short=createVoucherGrantService({pool:db,auth,secret:opts.secret,lifetimeSeconds:1});
      const expired=await short.create(owner.cookie,{voucherId:ids[9],email:'expired@example.test'});
      await new Promise(resolve=>setTimeout(resolve,1100));
      await assert.rejects(f.grantChoices(expired.authorization,'expired@example.test',other.code));
      const config=createRegistrationConfiguration(db,auth);const view=await config.read(sa.cookie);
      await config.write(sa.cookie,{kind:'settings',documentId:view.documents[0].id,defaultSponsorCode:other.code,enabled:false,reason:'Synthetic revoke publication'});
      await assert.rejects(f.finish(null,token,d,true));assert.equal(await loadRegistrationTrust(db),undefined);
    });
  }finally{
    if(server)await new Promise<void>(resolve=>server!.close(()=>resolve()));
    if(pool)await pool.end();if(schema){await admin.query('ROLLBACK');await admin.query('SET search_path TO public');await admin.query(`DROP SCHEMA ${schema} CASCADE`);}await admin.end();
  }
});
