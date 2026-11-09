import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFile, readdir, mkdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import pg from 'pg';
import { createLoginService, provisionLoginCredential } from '../lib/auth/service.ts';
import { SESSION_COOKIE } from '../lib/auth/primitives.ts';
import { handleAuth } from '../lib/auth/http.ts';
import { createVerificationService } from '../lib/verification/service.ts';
import { createSuperadminOperations } from '../lib/superadmin/service.ts';
import { createVoucherPurchaseService } from '../lib/vouchers/purchases.ts';
import { createRegistrationConfiguration } from '../lib/registration/configuration.ts';
import { testPolicy } from './helpers/verification.ts';

test('Superadmin stale MFA remains recoverable without a login redirect loop',{
  skip:!process.env.HEPIPRO_TEST_DB_URL,timeout:120_000,
},async t=>{
  const admin=new pg.Client({connectionString:process.env.HEPIPRO_TEST_DB_URL});await admin.connect();
  let schema:string|undefined,pool:pg.Pool|undefined;
  try{
    assert.equal((await admin.query('SELECT current_database() AS name')).rows[0].name,'hepipro_p02a_test');
    schema='superadmin_access_'+process.pid+'_'+randomBytes(4).toString('hex');
    await admin.query('CREATE SCHEMA '+schema);await admin.query('SET search_path TO '+schema);
    const directory=path.resolve(import.meta.dirname,'../../../db/migrations');
    // Match the existing production schema; this UI hotfix needs no migration.
    for(const file of (await readdir(directory)).filter(f=>f.endsWith('.up.sql')&&Number(f.slice(0,4))<=26).sort())await admin.query(await readFile(path.join(directory,file),'utf8'));
    pool=new pg.Pool({connectionString:process.env.HEPIPRO_TEST_DB_URL,max:2,options:'-c search_path='+schema});const db=pool;
    const secret=randomBytes(48).toString('hex'),fingerprint=randomBytes(48).toString('hex'),otpSecret=randomBytes(48).toString('hex'),codeSecret=randomBytes(48).toString('hex');
    const issuer='isolated-superadmin-access',origin='https://hepipro.test',messages:{code:string}[]=[];
    const otp=createVerificationService({pool:db,policy:testPolicy,otpSecret,fingerprintSecret:fingerprint,purpose:'login_mfa',
      email:{async send(message){messages.push(message);}},whatsapp:{async send(){throw new Error('No external test provider');}},adminAuth:{secret:'',issuer}});
    const policy={sessionSeconds:3600,pendingSeconds:300,freshMfaSeconds:300,windowSeconds:900,accountLimit:100,globalLimit:1000,passwordMinLength:15};
    const auth=createLoginService({pool:db,secret,issuer,rateSecret:fingerprint,policy,otp});
    const members=(await admin.query("INSERT INTO members(status) VALUES('Aktif'),('Aktif') RETURNING id")).rows;
    const password='isolated-superadmin-access-password';
    for(const [i,m] of members.entries())await provisionLoginCredential(db,{memberId:m.id,email:`access-${i}@example.test`,password,enabled:true,contactVerificationRef:'isolated-fixture-contact'},15);
    await admin.query('INSERT INTO verification_superadmins(member_id,enabled) VALUES($1,true)',[members[0].id]);
    const pending=await auth.login({email:'access-0@example.test',password},null);
    const pendingCookie=SESSION_COOKIE+'='+pending.cookie.value;
    assert.equal(pending.state,'MFA_REQUIRED');await assert.rejects(auth.authenticate(pendingCookie));
    const challenge=await auth.sendMfa(pendingCookie);
    const active=await auth.verifyMfa(pendingCookie,{...challenge,code:messages.at(-1)!.code,rememberDevice:false});
    const staleCookie=SESSION_COOKIE+'='+active.cookie.value;
    const memberLogin=await auth.login({email:'access-1@example.test',password},null);
    const memberCookie=SESSION_COOKIE+'='+memberLogin.cookie.value;
    const ops=createSuperadminOperations({pool:db,auth,purchases:createVoucherPurchaseService({pool:db,auth,codeSecret}),
      configuration:createRegistrationConfiguration(db,auth),verification:otp});
    await t.test('valid session and stale MFA are different; operational access stays blocked',async()=>{
      await ops.read(staleCookie);
      await admin.query("UPDATE auth_sessions SET mfa_verified_at=clock_timestamp()-interval '10 minutes' WHERE id=$1",[active.cookie.value.split('.')[0]]);
      assert.equal((await auth.authenticate(staleCookie)).role,'Superadmin');
      assert.equal(await auth.withSession(staleCookie,async(_db,actor)=>actor.freshMfa),false);
      await assert.rejects(ops.read(staleCookie));await assert.rejects(ops.read(memberCookie));await assert.rejects(ops.read(null));
    });
    await t.test('browser: stale session → in-place MFA → operational dashboard, with no login loop',{
      skip:!process.env.HEPIPRO_SUPERADMIN_BROWSER_BUILD||!process.env.HEPIPRO_PLAYWRIGHT_MODULE,
    },async()=>{
      const backend=createServer(async(req,res)=>{
        try{
          const chunks:Buffer[]=[];for await(const chunk of req)chunks.push(Buffer.from(chunk));
          const headers=new Headers();for(const [key,value] of Object.entries(req.headers))if(value)headers.set(key,Array.isArray(value)?value.join(';'):value);
          const request=new Request(origin+req.url,{method:req.method,headers,body:req.method==='POST'?Buffer.concat(chunks):undefined});
          const action=req.url?.endsWith('/send')?'sendMfa':'verifyMfa';
          const response=await handleAuth(request,action,()=>({service:auth,origin}));
          const outgoing=Object.fromEntries(response.headers);delete outgoing['set-cookie'];
          res.writeHead(response.status,{...outgoing,...(response.headers.has('set-cookie')?{'set-cookie':response.headers.getSetCookie()}:{})});
          res.end(Buffer.from(await response.arrayBuffer()));
        }catch{res.writeHead(500);res.end();}
      });
      await new Promise<void>(resolve=>backend.listen(0,'127.0.0.1',resolve));
      const listening=backend.address();assert.ok(listening&&typeof listening==='object');
      const connection=new URL(process.env.HEPIPRO_TEST_DB_URL!);connection.searchParams.set('options','-c search_path='+schema);
      // All secrets are new fixture values in memory; no production env is read.
      const env:NodeJS.ProcessEnv={...Object.fromEntries(Object.entries(process.env).filter(([key])=>!key.startsWith('HEPIPRO_')&&key!=='DATABASE_URL')),NODE_ENV:'production'};
      Object.assign(env,{NODE_ENV:'production',NODE_OPTIONS:'--max-old-space-size=192',NEXT_TELEMETRY_DISABLED:'1',
        HEPIPRO_DATABASE_URL:connection.toString(),HEPIPRO_AUTH_ORIGIN:origin,HEPIPRO_AUTH_ISSUER:issuer,
        HEPIPRO_AUTH_SECRET:secret,HEPIPRO_VERIFICATION_FINGERPRINT_SECRET:fingerprint,HEPIPRO_OTP_SECRET:otpSecret,
        HEPIPRO_SUPERADMIN_AUTH_SECRET:randomBytes(48).toString('hex'),HEPIPRO_VOUCHER_CODE_SECRET:codeSecret,
        HEPIPRO_SESSION_SECONDS:'3600',HEPIPRO_LOGIN_PENDING_SECONDS:'300',HEPIPRO_MFA_FRESH_SECONDS:'300',
        HEPIPRO_LOGIN_WINDOW_SECONDS:'900',HEPIPRO_LOGIN_ACCOUNT_LIMIT:'100',HEPIPRO_LOGIN_GLOBAL_LIMIT:'1000',HEPIPRO_PASSWORD_MIN_LENGTH:'15',
        HEPIPRO_OTP_DIGITS:'6',HEPIPRO_VERIFICATION_PROCESS_SECONDS:'3600',HEPIPRO_OTP_SECONDS:'300',HEPIPRO_OTP_PROOF_SECONDS:'600',
        HEPIPRO_MANUAL_PROOF_SECONDS:'600',HEPIPRO_OTP_MAX_ATTEMPTS:'3',HEPIPRO_OTP_COOLDOWN_SECONDS:'30',HEPIPRO_OTP_WINDOW_SECONDS:'900',
        HEPIPRO_OTP_SEND_LIMIT:'1000',HEPIPRO_OTP_VERIFY_LIMIT:'1000',HEPIPRO_SMTP_TIMEOUT_MS:'2000'});
      const app=spawn(process.execPath,['node_modules/next/dist/bin/next','start','--hostname','127.0.0.1','--port','33934'],{
        cwd:process.env.HEPIPRO_SUPERADMIN_BROWSER_BUILD,env,stdio:'ignore'});
      let browser;
      try{
        let ready=false;
        for(let attempt=0;attempt<40;attempt++){
          try{if((await fetch('http://127.0.0.1:33934/login',{signal:AbortSignal.timeout(1000)})).ok){ready=true;break;}}catch{}
          await new Promise(resolve=>setTimeout(resolve,250));
        }
        assert.ok(ready,'Isolated app must start');
        const {chromium}=await import(process.env.HEPIPRO_PLAYWRIGHT_MODULE!);
        browser=await chromium.launch({headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
        const context=await browser.newContext({viewport:{width:390,height:900}});
        await context.addCookies([{name:SESSION_COOKIE,value:active.cookie.value,domain:'hepipro.test',path:'/',secure:true,httpOnly:true,sameSite:'Strict'}]);
        await context.route(origin+'/**',async(route:{request:()=>{url:()=>string};fetch:(opts:unknown)=>Promise<unknown>;fulfill:(opts:unknown)=>Promise<void>;abort:()=>Promise<void>})=>{
          const url=new URL(route.request().url());
          const target=url.pathname.startsWith('/v1/auth/mfa/')?'http://127.0.0.1:'+listening.port:'http://127.0.0.1:33934';
          try{await route.fulfill({response:await route.fetch({url:target+url.pathname+url.search})});}catch{await route.abort();}
        });
        const page=await context.newPage(),navigations:string[]=[],errors:string[]=[];
        page.on('framenavigated',(frame:{url():string})=>{
          if(frame===page.mainFrame()){
            const pathname=new URL(frame.url()).pathname;
            if(navigations.at(-1)!==pathname)navigations.push(pathname);
          }
        });
        page.on('pageerror',()=>errors.push('script-error'));
        await page.goto(origin+'/login');
        await page.getByText('Verifikasi keamanan perlu diperbarui. Gunakan kode Email untuk membuka Superadmin.',{exact:true}).waitFor();
        await page.waitForTimeout(400);assert.equal(navigations.filter(p=>p==='/login').length,1);
        assert.equal(new URL(page.url()).pathname,'/superadmin');assert.equal(await page.locator('table').count(),0);
        assert.equal(await page.evaluate(async()=> (await fetch('/v1/superadmin-operations')).status),403);
        const screenshots=process.env.HEPIPRO_BROWSER_SCREENSHOT_DIR;
        if(screenshots)await mkdir(screenshots,{recursive:true});
        for(const width of [320,390,1440]){
          await page.setViewportSize({width,height:900});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
          if(screenshots)await page.screenshot({path:path.join(screenshots,'superadmin-mfa-'+width+'.png'),fullPage:true});
        }
        await page.getByRole('button',{name:'Kirim kode keamanan',exact:true}).click();
        await page.getByLabel('Kode keamanan',{exact:true}).waitFor();const code=messages.at(-1)!.code;
        await page.getByLabel('Kode keamanan',{exact:true}).fill(code==='000000'?'111111':'000000');
        await page.getByRole('button',{name:'Verifikasi keamanan',exact:true}).click();
        await page.getByRole('status').filter({hasText:'Verifikasi belum berhasil'}).waitFor();
        assert.equal(await page.locator('table').count(),0);
        await page.getByLabel('Kode keamanan',{exact:true}).fill(code);
        await page.getByRole('button',{name:'Verifikasi keamanan',exact:true}).click();
        await page.getByRole('heading',{name:'Member & keanggotaan',exact:true}).waitFor();
        assert.equal(new URL(page.url()).pathname,'/superadmin');assert.equal(navigations.filter(p=>p==='/login').length,1);
        assert.equal(await page.evaluate(async()=> (await fetch('/v1/superadmin-operations')).status),200);
        await assert.rejects(auth.authenticate(staleCookie));
        const cookie=(await context.cookies()).find((c:{name:string;value:string})=>c.name===SESSION_COOKIE)!;
        const freshCookie=SESSION_COOKIE+'='+cookie.value;
        assert.equal(await auth.withSession(freshCookie,async(_db,actor)=>actor.freshMfa),true);
        // A backend failure must be distinguished from an authentication failure.
        await admin.query('ALTER TABLE packages RENAME TO fixture_unavailable_packages');
        try{
          await page.reload();await page.getByText('Layanan Superadmin belum dapat dimuat.',{exact:false}).waitFor();
          assert.equal(await page.locator('table').count(),0);
          await page.getByRole('link',{name:'Gunakan akun lain',exact:true}).click();
          await page.getByRole('heading',{name:'Masuk ke akun Anda',exact:true}).waitFor();
          await page.waitForTimeout(400);assert.equal(new URL(page.url()).pathname,'/login');
        }finally{await admin.query('ALTER TABLE fixture_unavailable_packages RENAME TO packages');}
        await context.clearCookies();await context.addCookies([{name:SESSION_COOKIE,value:memberLogin.cookie.value,domain:'hepipro.test',path:'/',secure:true,httpOnly:true,sameSite:'Strict'}]);
        await page.goto(origin+'/superadmin');await page.getByText('Akun ini tidak memiliki akses Superadmin.',{exact:true}).waitFor();
        assert.equal(await page.locator('table').count(),0);assert.equal(await page.getByRole('link',{name:'Kembali ke Member Area'}).getAttribute('href'),'/dashboard');
        await context.clearCookies();await page.reload();await page.getByRole('link',{name:'Masuk dengan akun Superadmin'}).waitFor();
        assert.equal(await page.getByRole('link',{name:'Masuk dengan akun Superadmin'}).getAttribute('href'),'/login?switch=1');
        assert.deepEqual(errors,[]);
      }finally{
        await browser?.close();app.kill('SIGTERM');
        await new Promise<void>(resolve=>{if(app.exitCode!==null)return resolve();app.once('exit',()=>resolve());});
        await new Promise<void>(resolve=>backend.close(()=>resolve()));
      }
    });
  }finally{await pool?.end();if(schema)await admin.query('DROP SCHEMA '+schema+' CASCADE');await admin.end();}
});
