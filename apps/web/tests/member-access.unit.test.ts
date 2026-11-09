import assert from 'node:assert/strict';
import test from 'node:test';
import type { Pool } from 'pg';
import { createMemberAccountAccess } from '../lib/auth/member-access.ts';
import { handleMemberAccess } from '../lib/auth/member-access-http.ts';
import { requireSensitiveSession } from '../lib/auth/sensitive-session.ts';
import { LoginError } from '../lib/auth/primitives.ts';
import type { createLoginService } from '../lib/auth/service.ts';
import { testPolicy } from './helpers/verification.ts';
const pool={} as Pool,auth={} as ReturnType<typeof createLoginService>;
const setup={pool,auth,secret:'s'.repeat(48),otpSecret:'o'.repeat(48),fingerprintSecret:'f'.repeat(48),policy:testPolicy,email:{async send(){throw new Error('Unit must never send');}}};
test('account access rejects absent secrets and invalid OTP security policy before any database or provider work',()=>{
 for(const options of [{...setup,secret:''},{...setup,secret:setup.fingerprintSecret},{...setup,policy:{...testPolicy,maxAttempts:21}},{...setup,policy:{...testPolicy,otpSeconds:testPolicy.processSeconds+1}}])
  assert.throws(()=>createMemberAccountAccess(options));
});
test('short primary code never grants step-up authority for voucher spending or ownership',()=>{
 const actor={memberId:'1',role:'Member' as const,freshMfa:false};
 for(const primaryMethod of ['EMAIL_CODE','ADMIN_CODE'] as const)assert.throws(()=>requireSensitiveSession({...actor,primaryMethod}),e=>e instanceof LoginError&&e.code==='MFA_REQUIRED');
 requireSensitiveSession({...actor,primaryMethod:'PASSWORD'});
 requireSensitiveSession({...actor,primaryMethod:'EMAIL_CODE',freshMfa:true});
});
test('recovery API refuses cross-site, oversized, ambiguous and privilege-bearing input before service actions',async()=>{
 const service=createMemberAccountAccess(setup),runtime=()=>({origin:'https://hepipro.test',service});
 const request=(body:string,origin='https://hepipro.test')=>new Request('https://hepipro.test/v1/auth/access/login',{method:'POST',headers:{origin,'content-type':'application/json'},body});
 for(const [body,status] of [
  [JSON.stringify({email:'synthetic@example.test',code:'123456',role:'Superadmin'}),400],
  [JSON.stringify({email:'synthetic@example.test',code:'123456',verified:true}),400],
  ['[]',400],['null',400],['{',400],[' '.repeat(4097),400],
 ] as const)assert.equal((await handleMemberAccess(request(body),'login',runtime)).status,status);
 assert.equal((await handleMemberAccess(request('{}','https://evil.test'),'reset',runtime)).status,403);
 assert.equal((await handleMemberAccess(request('{}'),'unknown',runtime)).status,404);
 assert.equal((await handleMemberAccess(new Request('https://hepipro.test/v1/auth/access/login'),'login',runtime)).status,405);
});
