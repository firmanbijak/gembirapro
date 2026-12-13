import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {readFile,readdir} from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';
import {createGoogleOAuth} from '../lib/auth/google.ts';
import {createLoginService,provisionLoginCredential} from '../lib/auth/service.ts';
import {createVerificationService} from '../lib/verification/service.ts';
import {testPolicy} from './helpers/verification.ts';
import {SESSION_COOKIE} from '../lib/auth/primitives.ts';

const url=process.env.HEPIPRO_GOOGLE_TEST_DB_URL;
test('Google OAuth config, linking, replay prevention and existing MFA/session engine on disposable local schema',
  {skip:!url,timeout:180000},async t=>{
    const connection=new URL(url!);
    assert.equal(connection.hostname,'127.0.0.1');assert.equal(connection.port,'5432');assert.equal(connection.pathname,'/hepipro_dev');
    const admin=new pg.Client({connectionString:url});await admin.connect();
    const schema='google_test_'+randomBytes(8).toString('hex');let pool:pg.Pool|undefined;
    try{
      assert.equal((await admin.query('SELECT current_database() AS db')).rows[0].db,'hepipro_dev');
      await admin.query('CREATE SCHEMA '+schema);await admin.query('SET search_path TO '+schema);
      const dir=path.resolve(import.meta.dirname,'../../../db/migrations');
      for(const file of (await readdir(dir)).filter(f=>f.endsWith('.up.sql')).sort())await admin.query(await readFile(path.join(dir,file),'utf8'));
      pool=new pg.Pool({connectionString:url,max:2,options:'-c search_path='+schema,connectionTimeoutMillis:4000});
      const secret=()=>randomBytes(48).toString('hex'),messages:{code:string}[]=[];
      const otp=createVerificationService({pool,policy:testPolicy,purpose:'login_mfa',otpSecret:secret(),fingerprintSecret:secret(),
        email:{async send(message){messages.push(message);}},whatsapp:{async send(){throw Error('Disabled');}},adminAuth:{secret:'',issuer:'google-fixture'}});
      const auth=createLoginService({pool,otp,secret:secret(),issuer:'google-fixture',rateSecret:secret(),
        policy:{sessionSeconds:3600,pendingSeconds:600,freshMfaSeconds:300,windowSeconds:900,accountLimit:100,globalLimit:100,passwordMinLength:15}});
      const credentials:{memberId:string;email:string;password:string;enabled:boolean;contactVerificationRef:string}[]=[];
      for(let i=0;i<4;i++){
        const id=(await pool.query("INSERT INTO members(status) VALUES('Aktif') RETURNING id")).rows[0].id;
        const input={memberId:id,email:`google-fixture-${i}@${i<2?'example.test':'gmail.com'}`,password:randomBytes(32).toString('hex'),enabled:true,contactVerificationRef:'isolated-google-fixture'};
        await provisionLoginCredential(pool,input,15);credentials.push(input);
        if(i===1||i===3)await pool.query('INSERT INTO verification_superadmins(member_id,enabled) VALUES($1,true)',[id]);
      }
      const cookie=(value:string)=>SESSION_COOKIE+'='+value;
      const memberLogin=await auth.login(credentials[0]);const memberCookie=cookie(memberLogin.cookie.value);
      const saPending=await auth.login(credentials[1]);let saCookie=cookie(saPending.cookie.value);
      const challenge=await auth.sendMfa(saCookie);
      saCookie=cookie((await auth.verifyMfa(saCookie,{...challenge,code:messages.at(-1)!.code,rememberDevice:false})).cookie.value);
      const key=secret();let subject='google-fixture-member',googleEmail:string|undefined;
      const google=createGoogleOAuth(pool,auth,key,'https://hepipro.test',async input=>({
        iss:'https://accounts.google.com',sub:subject,aud:input.clientId,nonce:input.nonce,
        email_verified:true,email:googleEmail,iat:Math.floor(Date.now()/1000),exp:Math.floor(Date.now()/1000)+300}));
      await t.test('only fresh Superadmin configures; secret stays masked; stale version rejected',async()=>{
        const settings={version:null,clientId:'fixture.apps.googleusercontent.com',clientSecret:secret(),enabled:true};
        await assert.rejects(google.configure(memberCookie,settings));
        await assert.rejects(google.configure(cookie(saPending.cookie.value),settings));
        await google.configure(saCookie,settings);
        const read=await google.settings(saCookie) as {version:string;hasSecret:boolean};
        assert.ok(read.hasSecret);assert.ok(!('clientSecret' in read));
        await assert.rejects(google.configure(saCookie,settings));
      });
      const finish=async(flow:{url:string;browser:string})=>google.callback(new URL(flow.url).searchParams.get('state')!,flow.browser,'synthetic-code');
      await t.test('unlinked Google cannot create account or silently match Email',async()=>{
        await assert.rejects(finish(await google.start(null,'LOGIN')));
        assert.equal((await pool!.query('SELECT count(*)::integer AS n FROM members')).rows[0].n,4);
      });
      await t.test('password-confirmed linking; browser binding, PKCE, replay, configuration rotation',async()=>{
        await assert.rejects(google.start(memberCookie,'LINK','incorrect-password'));
        const flow=await google.start(memberCookie,'LINK',credentials[0].password);
        const params=new URL(flow.url).searchParams;assert.equal(params.get('code_challenge_method'),'S256');assert.ok(params.get('nonce'));
        await assert.rejects(google.callback(params.get('state')!,randomBytes(32).toString('base64url'),'synthetic-code'));
        assert.equal((await finish(flow)).linked,true);await assert.rejects(finish(flow));
        const invalidated=await google.start(null,'LOGIN');
        const config=await google.settings(saCookie) as {version:string};
        await google.configure(saCookie,{version:config.version,clientId:'fixture.apps.googleusercontent.com',clientSecret:'',enabled:true});
        await assert.rejects(finish(invalidated));
      });
      await t.test('linked Member uses real session and logout; unlink cannot be used without password',async()=>{
        const result=await finish(await google.start(null,'LOGIN'));assert.equal(result.login?.state,'ACTIVE');
        const header=cookie(result.login!.cookie.value);assert.equal((await auth.authenticate(header)).role,'Member');
        await auth.logout(header);await assert.rejects(auth.authenticate(header));
        await assert.rejects(google.unlink(memberCookie,'incorrect-password'));
      });
      await t.test('Superadmin Google opens dashboard without MFA, sensitive configuration still requires fresh MFA',async()=>{
        subject='google-fixture-superadmin';await finish(await google.start(saCookie,'LINK',credentials[1].password));
        const result=await finish(await google.start(null,'LOGIN'));assert.equal(result.login?.state,'ACTIVE');
        let header=cookie(result.login!.cookie.value);
        const direct=await auth.authenticate(header);assert.equal(direct.role,'Superadmin');assert.equal(await auth.withSession(header,async(_db,actor)=>actor.freshMfa),false);assert.equal(direct.mfaMethod,'none');
        await assert.rejects(google.settings(header));
        const challenge=await auth.sendMfa(header),code=messages.at(-1)!.code;
        await assert.rejects(auth.verifyMfa(header,{...challenge,code:code==='000000'?'111111':'000000',rememberDevice:false}));
        const verified=await auth.verifyMfa(header,{...challenge,code,rememberDevice:false});header=cookie(verified.cookie.value);
        const actor=await auth.authenticate(header);assert.equal(actor.role,'Superadmin');assert.equal(actor.mfaMethod,'otp');
        await auth.logout(header);await assert.rejects(auth.authenticate(header));
      });
      await t.test('unlink removes identity, disabled OAuth and expired state cannot log in',async()=>{
        await google.unlink(memberCookie,credentials[0].password);assert.equal((await google.linked(memberCookie)).linked,false);
        const flow=await google.start(null,'LOGIN');
        await pool!.query("UPDATE google_oauth_requests SET expires_at=clock_timestamp()-interval '1 second' WHERE consumed_at IS NULL");
        await assert.rejects(finish(flow));
      });
      await t.test('first Gmail login automatically links an existing Member; repeated and concurrent login keeps one binding',async()=>{
        subject='auto-member';googleEmail=credentials[2].email;
        const flows=await Promise.all([google.start(null,'LOGIN'),google.start(null,'LOGIN')]);
        const results=await Promise.all(flows.map(finish));
        for(const result of results){
          assert.equal(result.login?.state,'ACTIVE');
          assert.equal((await auth.authenticate(cookie(result.login!.cookie.value))).memberId,credentials[2].memberId);
        }
        assert.equal((await pool!.query('SELECT count(*)::integer AS n FROM google_oauth_links WHERE member_id=$1',[credentials[2].memberId])).rows[0].n,1);
        googleEmail='changed@gmail.com';
        assert.equal((await finish(await google.start(null,'LOGIN'))).login?.state,'ACTIVE');
      });
      await t.test('unknown, third-party, conflicting and disabled accounts never auto-link or create members',async()=>{
        subject='unknown';googleEmail='not-registered@gmail.com';await assert.rejects(finish(await google.start(null,'LOGIN')));
        googleEmail=credentials[0].email;await assert.rejects(finish(await google.start(null,'LOGIN')));
        subject='conflicting-subject';googleEmail=credentials[2].email;await assert.rejects(finish(await google.start(null,'LOGIN')));
        await pool!.query('UPDATE login_credentials SET enabled=false WHERE member_id=$1',[credentials[2].memberId]);
        subject='auto-member';await assert.rejects(finish(await google.start(null,'LOGIN')));
        await pool!.query('UPDATE login_credentials SET enabled=true WHERE member_id=$1',[credentials[2].memberId]);
        assert.equal((await pool!.query('SELECT count(*)::integer AS n FROM members')).rows[0].n,4);
      });
      await t.test('automatic Superadmin linking allows Google dashboard with optional login MFA enabled, without forging fresh MFA',async()=>{
        await pool!.query('UPDATE login_credentials SET mfa_enabled=true WHERE member_id=$1',[credentials[3].memberId]);
        assert.equal((await auth.login(credentials[3])).state,'MFA_REQUIRED');
        subject='auto-superadmin';googleEmail=credentials[3].email;
        const result=await finish(await google.start(null,'LOGIN'));assert.equal(result.login?.state,'ACTIVE');
        let header=cookie(result.login!.cookie.value);
        const direct=await auth.authenticate(header);assert.equal(direct.role,'Superadmin');assert.equal(await auth.withSession(header,async(_db,actor)=>actor.freshMfa),false);
        await assert.rejects(google.settings(header));
        const challenge=await auth.sendMfa(header),code=messages.at(-1)!.code;
        const verified=await auth.verifyMfa(header,{...challenge,code,rememberDevice:false});header=cookie(verified.cookie.value);
        const actor=await auth.authenticate(header);assert.equal(actor.role,'Superadmin');assert.equal(actor.mfaMethod,'otp');
        await auth.logout(header);await assert.rejects(auth.authenticate(header));
      });
    }finally{
      await pool?.end();
      // Only this newly-created disposable schema, never public or another DB.
      await admin.query('SET search_path TO public');await admin.query('DROP SCHEMA '+schema+' CASCADE');await admin.end();
    }
  });
