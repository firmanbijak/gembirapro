import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {readFile,readdir,mkdir} from 'node:fs/promises';
import {createServer} from 'node:http';
import path from 'node:path';
import test from 'node:test';
import pg from 'pg';
import {createLoginService,provisionLoginCredential} from '../lib/auth/service.ts';
import {createMemberAccountAccess} from '../lib/auth/member-access.ts';
import {handleMemberAccess} from '../lib/auth/member-access-http.ts';
import {handleAuth} from '../lib/auth/http.ts';
import {SESSION_COOKIE} from '../lib/auth/primitives.ts';
import {createVerificationService} from '../lib/verification/service.ts';
import {SmtpDeliveryError} from '../lib/verification/smtp.ts';
import {testPolicy} from './helpers/verification.ts';

test('password recovery reuses Email OTP without granting a session or bypassing MFA',{skip:!process.env.HEPIPRO_TEST_DB_URL,timeout:180000},async t=>{
 const client=new pg.Client({connectionString:process.env.HEPIPRO_TEST_DB_URL});await client.connect();
 let pool:pg.Pool|undefined;const schema='password_recovery_'+randomBytes(6).toString('hex');
 try{
  assert.equal((await client.query('SELECT current_database() AS db')).rows[0].db,'hepipro_p02a_test');
  await client.query('CREATE SCHEMA '+schema);await client.query('SET search_path TO '+schema);
  const migrations=path.resolve(import.meta.dirname,'../../../db/migrations');
  for(const f of (await readdir(migrations)).filter(f=>f.endsWith('.up.sql')).sort())await client.query(await readFile(path.join(migrations,f),'utf8'));
  await client.query(await readFile(path.join(migrations,'0029_password_recovery.down.sql'),'utf8'));
  await client.query(await readFile(path.join(migrations,'0029_password_recovery.up.sql'),'utf8'));
  pool=new pg.Pool({connectionString:process.env.HEPIPRO_TEST_DB_URL,max:2,options:'-c search_path='+schema});
  const db=pool,secret=randomBytes(48).toString('hex'),fingerprint=randomBytes(48).toString('hex'),otpSecret=randomBytes(48).toString('hex');
  const mfaCodes:{code:string}[]=[],mail:{destination:string;code:string;kind:string}[]=[];
  const policy={...testPolicy,cooldownSeconds:30};
  const otp=createVerificationService({pool:db,purpose:'login_mfa',policy,otpSecret,fingerprintSecret:fingerprint,email:{async send(m){mfaCodes.push(m);}},whatsapp:{async send(){throw Error('Disabled');}},adminAuth:{secret:'',issuer:'test'}});
  const auth=createLoginService({pool:db,secret,rateSecret:fingerprint,issuer:'recovery-test',otp,policy:{sessionSeconds:3600,pendingSeconds:300,freshMfaSeconds:300,windowSeconds:900,accountLimit:100,globalLimit:1000,passwordMinLength:15}});
  let deliveryFailure=false;
  const access=createMemberAccountAccess({pool:db,auth,secret,otpSecret,fingerprintSecret:fingerprint,policy,passwordMinLength:15,email:{async send(m){if(deliveryFailure)throw new SmtpDeliveryError('NOT_ACCEPTED');mail.push(m);}}});
  const origin='https://hepipro.test';
  const call=(action:string,body:unknown,source=origin)=>handleMemberAccess(new Request(origin+'/v1/auth/access/'+action,{method:'POST',headers:{Origin:source,'Content-Type':'application/json'},body:JSON.stringify(body)}),action,()=>({origin,service:access}));
  const actors:Record<string,{id:string;email:string;cookie:string}>={};
  for(const role of ['member','superadmin','other']){
   const id=(await client.query("INSERT INTO members(status) VALUES('Aktif') RETURNING id")).rows[0].id;
   const email=role+'@example.test';
   await provisionLoginCredential(db,{memberId:id,email,password:'old-fixture-password',enabled:true,contactVerificationRef:'test-email-proof'},15);
   if(role==='superadmin')await client.query('INSERT INTO verification_superadmins(member_id,enabled) VALUES($1,true)',[id]);
   const login=await auth.login({email,password:'old-fixture-password'});
   actors[role]={id,email,cookie:SESSION_COOKIE+'='+login.cookie.value};
  }
  const member=actors.member,sa=actors.superadmin;
  await t.test('request is generic, same-origin only and cooldown does not duplicate delivery',async()=>{
   assert.equal((await call('password-request',{email:member.email},'https://attacker.test')).status,403);
   const response=await call('password-request',{email:member.email});assert.equal(response.status,202);
   assert.deepEqual(await response.json(),await (await call('password-request',{email:'unknown@example.test'})).json());
   await access.dispatch();assert.equal(mail.length,1);assert.equal(mail[0].kind,'PASSWORD_RECOVERY');
   await access.requestPasswordRecovery(member.email);await access.dispatch();assert.equal(mail.length,1);
  });
  const first=mail[0].code;
  await t.test('wrong Email, wrong code and weak password cannot change credentials',async()=>{
   assert.notEqual((await call('password-recover',{email:actors.other.email,code:first,password:'new-fixture-password'})).status,200);
   assert.notEqual((await call('password-recover',{email:member.email,code:first==='000000'?'111111':'000000',password:'new-fixture-password'})).status,200);
   assert.equal((await call('password-recover',{email:member.email,code:first,password:'short'})).status,400);
   await assert.rejects(access.login(member.email,first,null));
  });
  await t.test('concurrent recovery succeeds once, revokes sessions and preserves credentials on replay',async()=>{
   const results=await Promise.all([call('password-recover',{email:member.email,code:first,password:'new-fixture-password'}),call('password-recover',{email:member.email,code:first,password:'another-fixture-password'})]);
   assert.equal(results.filter(r=>r.status===200).length,1);
   await assert.rejects(auth.authenticate(member.cookie));
   await assert.rejects(auth.login({email:member.email,password:'old-fixture-password'}));
   const winner=results[0].status===200?'new-fixture-password':'another-fixture-password';
   assert.equal((await auth.login({email:member.email,password:winner})).state,'ACTIVE');
   await assert.rejects(access.recoverPassword(member.email,first,'replayed-fixture-password'));
   assert.equal((await client.query('SELECT count(*)::int AS n FROM account_access_consumptions')).rows[0].n,1);
   assert.equal((await client.query("SELECT count(*)::int AS n FROM account_access_audit WHERE event='ACCESS_RESET' AND member_id=$1",[member.id])).rows[0].n,1);
  });
  await t.test('Superadmin recovery changes password but still requires MFA at next login',async()=>{
   await access.requestPasswordRecovery(sa.email);await access.dispatch();
   const code=mail.find(m=>m.destination===sa.email)!.code;
   assert.equal((await call('password-recover',{email:sa.email,code,password:'new-superadmin-password'})).status,200);
   const login=await auth.login({email:sa.email,password:'new-superadmin-password'});
   assert.equal(login.state,'MFA_REQUIRED');await assert.rejects(auth.authenticate(SESSION_COOKIE+'='+login.cookie.value));
  });
  await t.test('expired OTP and suspended member are rejected',async()=>{
   const other=actors.other;await access.requestPasswordRecovery(other.email);await access.dispatch();
   const code=mail.find(m=>m.destination===other.email)!.code;
   await client.query("UPDATE otp_challenges SET created_at=clock_timestamp()-interval '10 minutes',expires_at=clock_timestamp()-interval '1 second' WHERE process_id=(SELECT process_id FROM account_access_requests WHERE member_id=$1)",[other.id]);
   await assert.rejects(access.recoverPassword(other.email,code,'expired-fixture-password'));
   await client.query("UPDATE members SET status='Suspend' WHERE id=$1",[other.id]);
   const prior=mail.length;await access.requestPasswordRecovery(other.email);await access.dispatch();assert.equal(mail.length,prior);
  });
  await t.test('failed SMTP stays queued; retry does not fabricate sent status',async()=>{
   const id=(await client.query("INSERT INTO members(status) VALUES('Aktif') RETURNING id")).rows[0].id;
   await provisionLoginCredential(db,{memberId:id,email:'retry@example.test',password:'retry-old-password',enabled:true,contactVerificationRef:'fixture'},15);
   deliveryFailure=true;await access.requestPasswordRecovery('retry@example.test');await access.dispatch();
   assert.equal((await client.query('SELECT state FROM account_access_requests WHERE member_id=$1',[id])).rows[0].state,'PENDING');
   deliveryFailure=false;await client.query('UPDATE account_access_requests SET next_attempt_at=clock_timestamp() WHERE member_id=$1',[id]);await access.dispatch();
   assert.equal((await client.query('SELECT state FROM account_access_requests WHERE member_id=$1',[id])).rows[0].state,'SENT');
  });
  await t.test('rollback refuses to discard recovery history',async()=>{
   await assert.rejects(client.query(await readFile(path.join(migrations,'0029_password_recovery.down.sql'),'utf8')));await client.query('ROLLBACK');
  });
  await t.test('browser password default, recovery and referral on desktop/mobile',{skip:!process.env.HEPIPRO_BROWSER_APP_URL},async()=>{
   const {chromium}=await import(process.env.HEPIPRO_PLAYWRIGHT_MODULE!);
   const browser=await chromium.launch({headless:true,chromiumSandbox:false,args:['--disable-dev-shm-usage']});
   const server=createServer(async(req,res)=>{
    try{
     let raw='';for await(const chunk of req)raw+=chunk;
     const request=new Request(origin+req.url,{method:req.method,headers:{Origin:origin,'Content-Type':'application/json'},...(req.method==='POST'?{body:raw}:{})});
     const action=req.url?.split('/').at(-1)??'';
     const response=req.url==='/v1/auth/session'?Response.json({error:'Unauthorized'},{status:401}):req.url==='/v1/auth/login'?await handleAuth(request,'login',()=>({origin,service:auth})):await handleMemberAccess(request,action,()=>({origin,service:access}));
     if(action==='password-request'&&response.status===202)await access.dispatch();
     res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
    }catch{res.writeHead(500);res.end();}
   });
   await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));const address=server.address();assert.ok(address&&typeof address==='object');
   try{
    const app=process.env.HEPIPRO_BROWSER_APP_URL!,context=await browser.newContext();
    await context.route('**/v1/auth/**',async(route:{request:()=>{url:()=>string};fetch:(opts:unknown)=>Promise<unknown>;fulfill:(opts:unknown)=>Promise<void>})=>{const u=new URL(route.request().url());const response=await route.fetch({url:'http://127.0.0.1:'+address.port+u.pathname});await route.fulfill({response});});
    await context.addInitScript(()=>sessionStorage.setItem('hepipro.referral','hp001'));
    const page=await context.newPage();await page.emulateMedia({reducedMotion:'reduce'});
    const out=process.env.HEPIPRO_BROWSER_SCREENSHOT_DIR!;await mkdir(out,{recursive:true});
    for(const width of [1440,390,320]){
     await page.setViewportSize({width,height:900});await page.goto(app+'/login?switch=1');
     const password=page.getByLabel('Kata sandi',{exact:true});assert.equal(await password.getAttribute('type'),'password');
     await page.getByRole('button',{name:'Tampilkan kata sandi',exact:true}).click();assert.equal(await password.getAttribute('type'),'text');
     assert.equal(await page.getByRole('link',{name:'Daftar Sekarang',exact:true}).getAttribute('href'),'/register?ref=HP001');
     assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
     await page.screenshot({path:path.join(out,'login-password-'+width+'.png'),fullPage:true});
    }
    await page.goto(app+'/login?switch=1&ref=hp002');assert.equal(await page.getByRole('link',{name:'Daftar Sekarang',exact:true}).getAttribute('href'),'/register?ref=HP002');
    await page.getByRole('link',{name:'Lupa Password?',exact:true}).click();
    await page.waitForLoadState('networkidle');
    await page.getByLabel('Email',{exact:true}).fill('retry@example.test');
    await client.query("UPDATE account_access_requests SET requested_at=clock_timestamp()-interval '1 hour' WHERE member_id=(SELECT member_id FROM login_credentials WHERE email='retry@example.test')");
    await page.screenshot({path:path.join(out,'recovery-before-request.png'),fullPage:true});
    assert.equal(await page.locator('form').evaluate((form:HTMLFormElement)=>form.checkValidity()),true);
    const requested=page.waitForResponse((response:{url:()=>string;status:()=>number})=>response.url().endsWith('/v1/auth/access/password-request'));
    await page.getByRole('button',{name:'Kirim Email Pemulihan',exact:true}).click();
    assert.equal((await requested).status(),202);
    await page.getByLabel('Kode pemulihan dari Email',{exact:true}).waitFor();
    await page.getByLabel('Kode pemulihan dari Email',{exact:true}).fill(mail.filter(m=>m.destination==='retry@example.test').at(-1)!.code);
    await page.getByLabel('Password baru',{exact:true}).fill('browser-recovered-password');
    await page.getByRole('button',{name:'Simpan Password Baru',exact:true}).click();
    await page.getByRole('link',{name:'Masuk dengan Password Baru',exact:true}).waitFor();
    await page.screenshot({path:path.join(out,'password-recovered-320.png'),fullPage:true});
    await page.getByRole('link',{name:'Masuk dengan Password Baru',exact:true}).click();
    await page.getByLabel('Email',{exact:true}).fill('retry@example.test');await page.getByLabel('Kata sandi',{exact:true}).fill('incorrect-fixture-password');
    await page.getByRole('button',{name:'Masuk',exact:true}).click();await page.getByRole('alert').filter({hasText:'Email atau kata sandi belum sesuai'}).waitFor();
    await context.close();
   }finally{await browser.close();server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));}
  });
 }finally{await pool?.end();await client.query('DROP SCHEMA IF EXISTS '+schema+' CASCADE');await client.end();}
});
