import {randomBytes} from 'node:crypto';
import type {Pool,PoolClient} from 'pg';
import type {createLoginService} from './service.ts';
import {verifyPassword,validPasswordInput} from './passwords.ts';
import {digest,encryptContext,decryptContext,LoginError} from './primitives.ts';
import {exchangeGoogleCode,googleAuthoritativeEmail,type GoogleClaims} from './google-provider.ts';
import {GoogleAccountNotLinkedError} from './google-errors.ts';
import {verificationTransaction} from '../verification/service.ts';
import {registrationLookupLimit} from '../registration/request-limit.ts';

type Config={id:string;client_id:string;secret_cipher:Buffer;enabled:boolean};
type Context={mode:'LOGIN'|'LINK';verifier:string;nonce:string;cookie:string|null;credentialVersion:string|null};
type Flow={state_hash:Buffer;browser_hash:Buffer;settings_id:string;context_cipher:Buffer;expires_at:Date;consumed_at:Date|null};
type Auth=ReturnType<typeof createLoginService>;
export const GOOGLE_COOKIE='__Host-hepipro-google';
export function createGoogleOAuth(pool:Pool,auth:Auth,secret:string,origin:string,exchange=exchangeGoogleCode){
  if(Buffer.byteLength(secret)<32||new URL(origin).origin!==origin||!origin.startsWith('https://'))throw new LoginError('UNAVAILABLE');
  const redirectUri=origin+'/v1/auth/google/callback';
  async function latest(db:Pick<PoolClient,'query'>){return (await db.query<Config>('SELECT * FROM google_oauth_settings ORDER BY id DESC LIMIT 1')).rows[0];}
  async function admin(cookie:string|null,action:(db:PoolClient,memberId:string)=>Promise<unknown>){
    return auth.withSession(cookie,async(db,actor)=>{
      if('actingSuperadminId' in actor&&actor.actingSuperadminId)throw new LoginError('FORBIDDEN');
      if(actor.role!=='Superadmin'||!actor.freshMfa)throw new LoginError('FORBIDDEN');
      return action(db,actor.memberId);
    });
  }
  async function audit(db:PoolClient,memberId:string,event:string,settingsId?:string){
    await db.query('INSERT INTO google_oauth_audit(actor_member_id,event,settings_id) VALUES($1,$2,$3)',[memberId,event,settingsId??null]);
  }
  async function autoLink(db:PoolClient,claims:GoogleClaims,settingsId:string){
    // A bound subject stays the identity even if its Email later changes.
    if((await db.query('SELECT 1 FROM google_oauth_links WHERE subject=$1 FOR SHARE',[claims.sub])).rowCount)return;
    const email=googleAuthoritativeEmail(claims);
    if(!email)throw new GoogleAccountNotLinkedError();
    const account=(await db.query<{member_id:string}>(`SELECT c.member_id FROM login_credentials c
      JOIN members m ON m.id=c.member_id WHERE c.email=$1 AND c.enabled AND m.status='Aktif' FOR SHARE OF c,m`,[email])).rows[0];
    if(!account)throw new GoogleAccountNotLinkedError();
    // Never replace an existing Google identity, including simultaneous requests.
    const linked=await db.query(`INSERT INTO google_oauth_links(member_id,subject) VALUES($1,$2)
      ON CONFLICT DO NOTHING RETURNING member_id`,[account.member_id,claims.sub]);
    if(!linked.rowCount)throw new GoogleAccountNotLinkedError();
    await audit(db,account.member_id,'LINKED',settingsId);
  }
  async function reauthenticate(db:PoolClient,memberId:string,password:unknown){
    if(!validPasswordInput(password))throw new LoginError('INVALID_INPUT');
    const row=(await db.query<{password_hash:string|null;credential_version:string;status:string}>(
      `SELECT c.password_hash,c.credential_version,m.status FROM login_credentials c JOIN members m ON m.id=c.member_id
       WHERE c.member_id=$1 AND c.enabled FOR SHARE OF c,m`,[memberId])).rows[0];
    if(!row||row.status!=='Aktif'||!await verifyPassword(password,row.password_hash))throw new LoginError('UNAUTHORIZED');
    return row.credential_version;
  }
  async function requireMfa(db:PoolClient,actor:{memberId:string;role:string;freshMfa:boolean}){
    if('actingSuperadminId' in actor&&actor.actingSuperadminId)throw new LoginError('FORBIDDEN');
    const enabled=(await db.query('SELECT mfa_enabled FROM login_credentials WHERE member_id=$1',[actor.memberId])).rows[0]?.mfa_enabled;
    if((enabled||['Superadmin','Finance'].includes(actor.role))&&!actor.freshMfa)throw new LoginError('MFA_REQUIRED');
  }
  return {
    async configured(){const c=await latest(pool);return !!c?.enabled;},
    async settings(cookie:string|null){return admin(cookie,async db=>{const c=await latest(db);
      return {version:c?.id??null,clientId:c?.client_id??'',enabled:c?.enabled??false,hasSecret:!!c,redirectUri};});},
    async configure(cookie:string|null,input:Record<string,unknown>){
      if(Object.keys(input).sort().join(',')!=='clientId,clientSecret,enabled,version'||typeof input.clientId!=='string'
        ||!input.clientId.endsWith('.apps.googleusercontent.com')||!/^[A-Za-z0-9._-]{1,300}$/.test(input.clientId)
        ||typeof input.clientSecret!=='string'||input.clientSecret.length>2048||typeof input.enabled!=='boolean'
        ||!(input.version===null||typeof input.version==='string'&&/^[1-9][0-9]*$/.test(input.version)))throw new LoginError('INVALID_INPUT');
      return admin(cookie,async(db,memberId)=>{
        await db.query("SELECT pg_advisory_xact_lock(hashtextextended('google-oauth-config',0))");
        const old=await latest(db);if((old?.id??null)!==input.version)throw new LoginError('INVALID_INPUT');
        const key=input.clientSecret as string;
        const clientSecret=key|| (old&&old.client_id===input.clientId?decryptContext(secret,'google-client',old.secret_cipher):'');
        if(!clientSecret||/[\r\n\0]/.test(clientSecret))throw new LoginError('INVALID_INPUT');
        const c=(await db.query<Config>(`INSERT INTO google_oauth_settings(client_id,secret_cipher,enabled,actor_member_id)
          VALUES($1,$2,$3,$4) RETURNING *`,[input.clientId,encryptContext(secret,'google-client',clientSecret),input.enabled,memberId])).rows[0];
        await audit(db,memberId,'CONFIGURED',c.id);return {saved:true};
      });
    },
    async linked(cookie:string|null){return auth.withSession(cookie,async(db,actor)=>({linked:!!(await db.query('SELECT 1 FROM google_oauth_links WHERE member_id=$1',[actor.memberId])).rowCount}));},
    async unlink(cookie:string|null,password:unknown){
      await registrationLookupLimit(pool,secret,'google-unlink');
      return auth.withSession(cookie,async(db,actor)=>{
        await requireMfa(db,actor);
        await reauthenticate(db,actor.memberId,password);
        await db.query('DELETE FROM google_oauth_links WHERE member_id=$1',[actor.memberId]);
        await audit(db,actor.memberId,'UNLINKED');return {unlinked:true};
      });
    },
    async start(cookie:string|null,mode:'LOGIN'|'LINK',password?:unknown){
      await registrationLookupLimit(pool,secret,'google-start');
      const c=await latest(pool);if(!c?.enabled)throw new LoginError('UNAVAILABLE');
      let credentialVersion:string|null=null;
      if(mode==='LINK')credentialVersion=await auth.withSession(cookie,async(db,actor)=>{
        await requireMfa(db,actor);
        return reauthenticate(db,actor.memberId,password);
      });
      const state=randomBytes(32).toString('base64url'),browser=randomBytes(32).toString('base64url');
      const context:Context={mode,verifier:randomBytes(32).toString('base64url'),nonce:randomBytes(32).toString('base64url'),
        cookie:mode==='LINK'?cookie:null,credentialVersion};
      await pool.query(`INSERT INTO google_oauth_requests(state_hash,browser_hash,settings_id,context_cipher,expires_at)
        VALUES($1,$2,$3,$4,clock_timestamp()+interval '5 minutes')`,
      [digest(state),digest(browser),c.id,encryptContext(secret,state,JSON.stringify(context))]);
      const url=new URL('https://accounts.google.com/o/oauth2/v2/auth');
      url.search=new URLSearchParams({client_id:c.client_id,redirect_uri:redirectUri,response_type:'code',scope:'openid email',
        state,nonce:context.nonce,code_challenge:digest(context.verifier).toString('base64url'),code_challenge_method:'S256',prompt:'select_account'}).toString();
      return {url:url.toString(),browser};
    },
    async callback(state:string,browser:string,code:string){
      if(!/^[A-Za-z0-9_-]{43}$/.test(state)||!/^[A-Za-z0-9_-]{43}$/.test(browser)||!code||code.length>4096)throw new LoginError('INVALID_INPUT');
      await registrationLookupLimit(pool,secret,'google-callback');
      // Consume before remote exchange: a failed callback can never be replayed.
      const f=(await pool.query<Flow>(`UPDATE google_oauth_requests SET consumed_at=clock_timestamp()
        WHERE state_hash=$1 AND browser_hash=$2 AND consumed_at IS NULL AND expires_at>clock_timestamp() RETURNING *`,[digest(state),digest(browser)])).rows[0];
      if(!f)throw new LoginError('UNAUTHORIZED');
      const c=await latest(pool);if(!c?.enabled||c.id!==f.settings_id)throw new LoginError('UNAVAILABLE');
      const context=JSON.parse(decryptContext(secret,state,f.context_cipher)) as Context;
      const claims=await exchange({code,verifier:context.verifier,nonce:context.nonce,clientId:c.client_id,
        clientSecret:decryptContext(secret,'google-client',c.secret_cipher),redirectUri});
      // Persist rate counters before the session transaction; never acquire a
      // second pool connection while holding its configuration lock.
      if(context.mode==='LOGIN')await auth.limitGoogleLogin(claims.sub,googleAuthoritativeEmail(claims));
      return verificationTransaction(pool,async db=>{
        // Serialize configuration changes with completion. Never use stale settings.
        await db.query("SELECT pg_advisory_xact_lock(hashtextextended('google-oauth-config',0))");
        const current=await latest(db);if(!current?.enabled||current.id!==c.id)throw new LoginError('UNAVAILABLE');
        if(context.mode==='LOGIN'){
          await autoLink(db,claims,c.id);
          return {login:await auth.loginWithGoogle(db,claims.sub),linked:false};
        }
        await auth.withSession(context.cookie,async(client,actor)=>{
          const account=(await client.query<{credential_version:string}>(
            'SELECT credential_version FROM login_credentials WHERE member_id=$1 FOR SHARE',[actor.memberId])).rows[0];
          if(account.credential_version!==context.credentialVersion)throw new LoginError('UNAUTHORIZED');
          await requireMfa(client,actor);
          await client.query('INSERT INTO google_oauth_links(member_id,subject) VALUES($1,$2)',[actor.memberId,claims.sub]);
          await audit(client,actor.memberId,'LINKED');
        },db);
        return {linked:true};
      });
    },
  };
}
