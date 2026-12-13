import test from 'node:test';
import assert from 'node:assert/strict';
import {handleGoogle} from '../lib/auth/google-http.ts';
import {GoogleAccountNotLinkedError,googleCallbackFailure} from '../lib/auth/google-errors.ts';
import {LoginError} from '../lib/auth/primitives.ts';

test('Google callback failure exposes only a safe, actionable reason',()=>{
  assert.equal(googleCallbackFailure(new GoogleAccountNotLinkedError()),'link-required');
  for(const error of [new Error('private-provider-response'),new LoginError('UNAUTHORIZED'),null]){
    assert.equal(googleCallbackFailure(error),'failed');
  }
});
test('unlinked and invalid callbacks redirect safely and clear only the OAuth cookie',async()=>{
  const previous=process.env.HEPIPRO_AUTH_ORIGIN;
  process.env.HEPIPRO_AUTH_ORIGIN='https://hepipro.test';
  try{
    for(const [error,reason] of [[new GoogleAccountNotLinkedError(),'link-required'],[new Error('private-provider-response'),'failed']] as const){
      const service={async callback(){throw error;}} as unknown as ReturnType<NonNullable<Parameters<typeof handleGoogle>[2]>>['service'];
      const load=()=>({origin:'https://hepipro.test',service});
      const response=await handleGoogle(new Request('https://hepipro.test/v1/auth/google/callback?state=synthetic&code=synthetic',
        {headers:{cookie:'__Host-hepipro-google=synthetic'}}),'callback',load);
      assert.equal(response.status,303);
      assert.equal(response.headers.get('Location'),'https://hepipro.test/login?google='+reason);
      assert.match(response.headers.get('Set-Cookie')!,/^__Host-hepipro-google=;.*Secure; HttpOnly; SameSite=Lax; Max-Age=0$/);
      assert.equal(response.headers.get('Cache-Control'),'no-store');
      assert.equal(response.headers.get('Referrer-Policy'),'no-referrer');
      assert.ok(!JSON.stringify([...response.headers]).includes('private-provider-response'));
    }
  }finally{
    if(previous===undefined)delete process.env.HEPIPRO_AUTH_ORIGIN;else process.env.HEPIPRO_AUTH_ORIGIN=previous;
  }
});
test('successful Google callback enters cookie-aware completion; pending MFA never enters dashboard',async()=>{
  for(const [state,target] of [['ACTIVE','/login/google-complete'],['MFA_REQUIRED','/login/google-mfa']] as const){
    const service={async callback(){return {linked:false,login:{state,cookie:{name:'__Host-hepipro-session',value:'synthetic-opaque-session',maxAge:300}}};}} as unknown as ReturnType<NonNullable<Parameters<typeof handleGoogle>[2]>>['service'];
    const response=await handleGoogle(new Request('https://hepipro.test/v1/auth/google/callback?state=synthetic&code=synthetic',
      {headers:{cookie:'__Host-hepipro-google=synthetic'}}),'callback',()=>({origin:'https://hepipro.test',service}));
    assert.equal(response.status,303);assert.equal(response.headers.get('Location'),'https://hepipro.test'+target);
    assert.ok(response.headers.get('Set-Cookie')?.includes('SameSite=Strict'));
    assert.equal(response.headers.get('Cache-Control'),'no-store');
  }
});
