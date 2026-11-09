import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {readFile,readdir,mkdir} from 'node:fs/promises';
import {createServer} from 'node:http';
import path from 'node:path';
import test from 'node:test';
import pg from 'pg';
import {createLoginService,provisionLoginCredential} from '../lib/auth/service.ts';
import {createVerificationService} from '../lib/verification/service.ts';
import {createMemberIdentity} from '../lib/member-api/identity.ts';
import {handleMemberIdentity} from '../lib/member-api/identity-http.ts';
import {SESSION_COOKIE} from '../lib/auth/primitives.ts';
import {testPolicy} from './helpers/verification.ts';

test('post-registration NIK privacy, uniqueness, audit and authorization',{skip:!process.env.HEPIPRO_TEST_DB_URL,timeout:180000},async t=>{
 const client=new pg.Client({connectionString:process.env.HEPIPRO_TEST_DB_URL});await client.connect();let pool:pg.Pool|undefined;
 const schema='nik_'+randomBytes(6).toString('hex');
 try{
  assert.equal((await client.query('SELECT current_database() AS db')).rows[0].db,'hepipro_p02a_test');
  await client.query('CREATE SCHEMA '+schema);await client.query('SET search_path TO '+schema);
  const dir=path.resolve(import.meta.dirname,'../../../db/migrations');
  for(const f of (await readdir(dir)).filter(f=>f.endsWith('.up.sql')).sort())await client.query(await readFile(path.join(dir,f),'utf8'));
  await client.query(await readFile(path.join(dir,'0030_member_nik.down.sql'),'utf8'));await client.query(await readFile(path.join(dir,'0030_member_nik.up.sql'),'utf8'));
  pool=new pg.Pool({connectionString:process.env.HEPIPRO_TEST_DB_URL,max:2,options:'-c search_path='+schema});
  const secret=randomBytes(48).toString('hex'),fingerprint=randomBytes(48).toString('hex');
  const otp=createVerificationService({pool,purpose:'login_mfa',policy:testPolicy,otpSecret:randomBytes(48).toString('hex'),fingerprintSecret:fingerprint,email:{async send(){throw Error('Disabled');}},whatsapp:{async send(){throw Error('Disabled');}},adminAuth:{secret:'',issuer:'fixture'}});
  const auth=createLoginService({pool,secret,rateSecret:fingerprint,issuer:'nik-test',otp,policy:{sessionSeconds:3600,pendingSeconds:300,freshMfaSeconds:300,windowSeconds:900,accountLimit:100,globalLimit:1000,passwordMinLength:15}});
  const service=createMemberIdentity(pool,auth,secret),origin='https://hepipro.test';
  const members:{id:string;cookie:string}[]=[];
  for(let i=0;i<4;i++){
   const id=(await client.query("INSERT INTO members(status) VALUES('Aktif') RETURNING id")).rows[0].id;
   await provisionLoginCredential(pool,{memberId:id,email:'nik-'+i+'@example.test',password:'synthetic-nik-password',enabled:true,contactVerificationRef:'fixture'},15);
   members.push({id,cookie:SESSION_COOKIE+'='+(await auth.login({email:'nik-'+i+'@example.test',password:'synthetic-nik-password'})).cookie.value});
  }
  const call=(cookie:string|null,body?:unknown,source=origin)=>handleMemberIdentity(new Request(origin+'/v1/member-profile/identity',{method:body===undefined?'GET':'POST',headers:{...(cookie?{cookie}:{}),Origin:source,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})}),()=>({origin,service}));
  const nik='0000000000000001',second='0000000000000002';
  await t.test('anonymous, forged session, CSRF, malformed input and identity spoofing denied',async()=>{
   assert.equal((await call(null)).status,401);assert.equal((await call(SESSION_COOKIE+'=forged',{nik})).status,401);
   assert.equal((await call(members[0].cookie,{nik},'https://evil.test')).status,403);
   for(const invalid of ['123','123456789012345a',1234567890123456])assert.equal((await call(members[0].cookie,{nik:invalid})).status,400);
   assert.equal((await call(members[0].cookie,{nik,memberId:members[1].id})).status,400);
   assert.equal((await call(members[0].cookie,{nik,name:'Other person'})).status,400);
  });
  await t.test('concurrent submissions of one NIK across accounts produce one owner and audit',async()=>{
   const responses=await Promise.all([call(members[0].cookie,{nik}),call(members[1].cookie,{nik})]);
   assert.deepEqual(responses.map(r=>r.status).sort(),[200,409]);
   const owner=(await client.query('SELECT member_id,nik_hash,nik_ciphertext FROM member_identity_records')).rows[0];
   assert.equal(owner.nik_hash.length,32);assert.equal(owner.nik_ciphertext.length,44);
   assert.equal(owner.nik_ciphertext.includes(Buffer.from(nik)),false);
   const winner=members.find(m=>m.id===owner.member_id)!;
   assert.equal((await call(winner.cookie,{nik})).status,200);
   assert.equal((await call(winner.cookie,{nik:second})).status,409);
   const response=await call(winner.cookie),text=await response.text();assert.equal(text.includes(nik),false);
   const view=JSON.parse(text);assert.equal(view.identityVerified,false);assert.equal(view.maskedNik,'•••• •••• •••• 0001');
   assert.equal((await client.query('SELECT count(*)::int AS n FROM member_identity_audit')).rows[0].n,1);
   const other=members.find(m=>m.id!==winner.id)!;assert.equal((await (await call(other.cookie)).json()).recorded,false);
   await assert.rejects(client.query("UPDATE member_identity_records SET nik_last4='9999'"));await assert.rejects(client.query('DELETE FROM member_identity_records'));
   await assert.rejects(client.query('DELETE FROM member_identity_audit'));
  });
  await t.test('concurrent same-account retry is idempotent and audit failure rolls back',async()=>{
   const cookie=members[2].cookie;
   assert.deepEqual((await Promise.all([call(cookie,{nik:second}),call(cookie,{nik:second})])).map(r=>r.status),[200,200]);
   await client.query("CREATE FUNCTION reject_identity_audit() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'test audit unavailable'; END $$; CREATE TRIGGER test_fail_identity BEFORE INSERT ON member_identity_audit FOR EACH ROW EXECUTE FUNCTION reject_identity_audit()");
   try{assert.equal((await call(members[3].cookie,{nik:'0000000000000003'})).status,503);assert.equal((await (await call(members[3].cookie)).json()).recorded,false);}
   finally{await client.query('DROP TRIGGER test_fail_identity ON member_identity_audit;DROP FUNCTION reject_identity_audit()');}
   await client.query("UPDATE members SET status='Suspend' WHERE id=$1",[members[3].id]);
   assert.equal((await call(members[3].cookie,{nik:'0000000000000003'})).status,403);
   await client.query("UPDATE members SET status='Aktif' WHERE id=$1",[members[3].id]);
   await assert.rejects(client.query(await readFile(path.join(dir,'0030_member_nik.down.sql'),'utf8')));await client.query('ROLLBACK');
  });
  await t.test('profile browser desktop/mobile saves NIK once and shows only masked value',{skip:!process.env.HEPIPRO_BROWSER_APP_URL},async()=>{
   const {chromium}=await import(process.env.HEPIPRO_PLAYWRIGHT_MODULE!);
   const browser=await chromium.launch({headless:true,chromiumSandbox:false,args:['--disable-dev-shm-usage']});
   const server=createServer(async(req,res)=>{
    try{
     let body='';for await(const c of req)body+=c;
     const request=new Request(origin+'/v1/member-profile/identity',{method:req.method,headers:{Origin:origin,'Content-Type':'application/json',cookie:members[3].cookie},...(req.method==='POST'?{body}:{})});
     const response=await handleMemberIdentity(request,()=>({origin,service}));
     res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
    }catch{res.writeHead(500);res.end();}
   });
   await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const address=server.address();assert.ok(address&&typeof address==='object');
   try{
    const context=await browser.newContext(),page=await context.newPage();await page.emulateMedia({reducedMotion:'reduce'});
    await context.route('**/v1/member-profile/identity',async(route:{request:()=>{url:()=>string};fetch:(v:unknown)=>Promise<unknown>;fulfill:(v:unknown)=>Promise<void>})=>{const r=await route.fetch({url:'http://127.0.0.1:'+address.port+'/v1/member-profile/identity'});await route.fulfill({response:r});});
    const output=process.env.HEPIPRO_BROWSER_SCREENSHOT_DIR!;await mkdir(output,{recursive:true});
    for(const width of [1440,390,320]){
     await page.setViewportSize({width,height:900});await page.goto(process.env.HEPIPRO_BROWSER_APP_URL+'/dashboard/akun');
     await page.getByLabel('NIK — wajib 16 angka',{exact:true}).waitFor();assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
     await page.screenshot({path:path.join(output,'nik-profile-'+width+'.png'),fullPage:true});
    }
    await page.getByLabel('NIK — wajib 16 angka',{exact:true}).fill('0000000000000003');
    await page.getByRole('button',{name:'Simpan NIK',exact:true}).click();await page.getByText('NIK tercatat',{exact:true}).waitFor();
    assert.equal((await page.locator('body').innerText()).includes('0000000000000003'),false);
    await page.screenshot({path:path.join(output,'nik-saved-320.png'),fullPage:true});await context.close();
   }finally{await browser.close();server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));}
  });
 }finally{await pool?.end();await client.query('DROP SCHEMA IF EXISTS '+schema+' CASCADE');await client.end();}
});
