import { createPublicKey, verify, type JsonWebKey } from 'node:crypto';
import { LoginError } from './primitives.ts';

const unavailable=()=>new LoginError('UNAVAILABLE');
export type GoogleClaims={iss:string;sub:string;aud:string;azp?:string;exp:number;iat:number;nonce:string;email_verified:boolean;email?:string;hd?:string};
// Call only with verified OIDC claims. Google is not authoritative for third-party email.
export function googleAuthoritativeEmail(claims:GoogleClaims):string|null{
  if(claims.email_verified!==true||typeof claims.email!=='string'||claims.email.length>254
    ||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(claims.email))return null;
  const email=claims.email.toLowerCase(),domain=email.split('@')[1];
  return domain==='gmail.com'||typeof claims.hd==='string'&&/^[a-z0-9.-]+$/i.test(claims.hd)&&claims.hd.toLowerCase()===domain?email:null;
}
export function verifyGoogleToken(token:string,keys:JsonWebKey[],clientId:string,nonce:string,now=Math.floor(Date.now()/1000)):GoogleClaims{
  try{
    if(typeof token!=='string'||token.length>16384)throw unavailable();
    const parts=token.split('.');if(parts.length!==3||parts.some(p=>!p||!/^[A-Za-z0-9_-]+$/.test(p)))throw unavailable();
    const header=JSON.parse(Buffer.from(parts[0],'base64url').toString());
    const body=JSON.parse(Buffer.from(parts[1],'base64url').toString()) as GoogleClaims;
    if(header.alg!=='RS256'||typeof header.kid!=='string'||header.crit)throw unavailable();
    const key=keys.find(k=>k.kid===header.kid&&k.kty==='RSA'&&(!k.use||k.use==='sig')&&(!k.alg||k.alg==='RS256'));
    if(!key||!verify('RSA-SHA256',Buffer.from(parts[0]+'.'+parts[1]),createPublicKey({key,format:'jwk'}),Buffer.from(parts[2],'base64url')))
      throw unavailable();
    if(!['https://accounts.google.com','accounts.google.com'].includes(body.iss)||body.aud!==clientId
      ||(body.azp!==undefined&&body.azp!==clientId)||typeof body.sub!=='string'||!body.sub||body.sub.length>255
      ||body.nonce!==nonce||body.email_verified!==true||!Number.isInteger(body.exp)||body.exp<=now
      ||!Number.isInteger(body.iat)||body.iat>now+60||body.iat<now-600)throw unavailable();
    return body;
  }catch{throw unavailable();}
}
async function json(url:string,init?:RequestInit){
  const response=await fetch(url,{...init,redirect:'error',signal:AbortSignal.timeout(10000),cache:'no-store'});
  if(!response.ok)throw unavailable();
  const text=await response.text();if(text.length>65536)throw unavailable();return JSON.parse(text);
}
export async function exchangeGoogleCode(input:{code:string;verifier:string;clientId:string;clientSecret:string;redirectUri:string;nonce:string}){
  const tokens=await json('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},
    body:new URLSearchParams({grant_type:'authorization_code',code:input.code,code_verifier:input.verifier,
      client_id:input.clientId,client_secret:input.clientSecret,redirect_uri:input.redirectUri})});
  const jwks=await json('https://www.googleapis.com/oauth2/v3/certs');
  if(!Array.isArray(jwks.keys)||jwks.keys.length>20)throw unavailable();
  return verifyGoogleToken(tokens.id_token,jwks.keys,input.clientId,input.nonce);
}
