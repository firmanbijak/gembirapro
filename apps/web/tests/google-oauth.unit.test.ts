import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {verifyGoogleToken,googleAuthoritativeEmail} from '../lib/auth/google-provider.ts';
import {encryptContext,decryptContext} from '../lib/auth/primitives.ts';

const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
const jwk={...publicKey.export({format:'jwk'}),kid:'fixture-key',use:'sig',alg:'RS256'};
const now=Math.floor(Date.now()/1000),client='fixture.apps.googleusercontent.com';
const claims={iss:'https://accounts.google.com',sub:'google-test-subject',aud:client,exp:now+300,iat:now,nonce:'test-nonce',email_verified:true};
function token(body:Record<string,unknown>,header:Record<string,unknown>={alg:'RS256',kid:'fixture-key'}){
  const input=Buffer.from(JSON.stringify(header)).toString('base64url')+'.'+Buffer.from(JSON.stringify(body)).toString('base64url');
  return input+'.'+sign('RSA-SHA256',Buffer.from(input),privateKey).toString('base64url');
}
test('Google identity validates signature, issuer, audience, nonce and time before accepting sub',()=>{
  assert.equal(verifyGoogleToken(token(claims),[jwk],client,'test-nonce',now).sub,claims.sub);
  for(const change of [{iss:'https://attacker.test'},{aud:'other-client'},{azp:'other-client'},{nonce:'replay'},
    {exp:now},{iat:now+120},{iat:now-601},{email_verified:false},{sub:''},{exp:'99999999999'}]){
    assert.throws(()=>verifyGoogleToken(token({...claims,...change}),[jwk],client,'test-nonce',now));
  }
  assert.throws(()=>verifyGoogleToken(token(claims,{alg:'none',kid:'fixture-key'}),[jwk],client,'test-nonce',now));
  assert.throws(()=>verifyGoogleToken(token(claims),[],client,'test-nonce',now));
  const other=generateKeyPairSync('rsa',{modulusLength:2048}).publicKey.export({format:'jwk'});
  assert.throws(()=>verifyGoogleToken(token(claims),[{...other,kid:'fixture-key'}],client,'test-nonce',now));
  assert.throws(()=>verifyGoogleToken('malformed',[jwk],client,'test-nonce',now));
});
test('OAuth secrets and state context are encrypted and bound to their purpose',()=>{
  const secret='fixture-only-key-'.repeat(4),text='synthetic-secret-only';
  const encrypted=encryptContext(secret,'google-client',text);
  assert.equal(encrypted.includes(Buffer.from(text)),false);
  assert.equal(decryptContext(secret,'google-client',encrypted),text);
  assert.throws(()=>decryptContext(secret,'different-state',encrypted));
  assert.throws(()=>decryptContext('different-fixture-secret'.repeat(3),'google-client',encrypted));
});
test('automatic linking trusts only verified Gmail or matching Google Workspace authority',()=>{
  assert.equal(googleAuthoritativeEmail({...claims,email:'Fixture@Gmail.com'}),'fixture@gmail.com');
  assert.equal(googleAuthoritativeEmail({...claims,email:'fixture@company.test',hd:'company.test'}),'fixture@company.test');
  for(const change of [{email:'fixture@thirdparty.test'},{email:'fixture@company.test',hd:'attacker.test'},
    {email:'fixture@gmail.com',email_verified:false},{email:'fixture@gmail.com.attacker.test'},
    {email:'fixture@gmail.com\n'},{email:'fixture@gmail.com@attacker.test'},{}])assert.equal(googleAuthoritativeEmail({...claims,...change}),null);
});
