import { authError } from './http.ts';
import { VerificationError } from '../verification/service.ts';
import { clearSessionCookie,LoginError,type ServerCookie } from './primitives.ts';
import type { createMemberAccountAccess } from './member-access.ts';
type Runtime={origin:string;service:ReturnType<typeof createMemberAccountAccess>};
const json=(value:unknown,status=200,cookie?:ServerCookie)=>{
 const response=Response.json(value,{status,headers:{'Cache-Control':'no-store','Vary':'Cookie','Referrer-Policy':'no-referrer'}});
 if(cookie)response.headers.set('Set-Cookie',`${cookie.name}=${cookie.value}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${cookie.maxAge}; Expires=${cookie.expires.toUTCString()}`);
 return response;
};
export async function handleMemberAccess(request:Request,action:string,runtime:()=>Runtime){
 try{
  if(!['request','login','reset','email-request','email-confirm','password-request','password-recover'].includes(action))return json({error:'NOT_FOUND'},404);
  if(request.method!=='POST')return json({error:'METHOD_NOT_ALLOWED'},405);
  const {origin,service}=runtime();
  if(request.headers.get('origin')!==origin||request.headers.get('sec-fetch-site')==='cross-site')throw new LoginError('FORBIDDEN');
  if(request.headers.get('content-type')?.split(';')[0]!=='application/json'||!request.body)throw new LoginError('INVALID_INPUT');
  const reader=request.body.getReader(),chunks:Uint8Array[]=[];let size=0;
  try{for(;;){const r=await reader.read();if(r.done)break;size+=r.value.length;if(size>4096){await reader.cancel();throw new LoginError('INVALID_INPUT');}chunks.push(r.value);}}finally{reader.releaseLock();}
  let body:Record<string,unknown>;try{body=JSON.parse(Buffer.concat(chunks).toString());if(!body||typeof body!=='object'||Array.isArray(body))throw new Error();}catch{throw new LoginError('INVALID_INPUT');}
  const keys:Record<string,string>={'password-request':'email','password-recover':'code,email,password',request:'email',login:'code,email',reset:'memberId','email-request':'email,memberId','email-confirm':'code,memberId'};
  if(Object.keys(body).sort().join(',')!==keys[action]||!Object.values(body).every(v=>typeof v==='string'))throw new LoginError('INVALID_INPUT');
  const cookie=request.headers.get('cookie');
  if(action==='password-request'){await service.requestPasswordRecovery(body.email as string);return json({status:'ACCEPTED'},202);}
  if(action==='password-recover'){await service.recoverPassword(body.email as string,body.code as string,body.password as string);return json({status:'UPDATED'},200,clearSessionCookie());}
  if(action==='request'){await service.request(body.email as string);return json({status:'ACCEPTED'},202);}
  if(action==='login'){const result=await service.login(body.email as string,body.code as string,cookie);return json({state:result.state},200,result.cookie);}
  if(action==='reset')return json(await service.reset(cookie,body.memberId as string));
  if(action==='email-request')return json(await service.requestEmailChange(cookie,body.email as string,(body.memberId as string)||undefined),202);
  await service.changeEmail(cookie,body.code as string,(body.memberId as string)||undefined);
  return json({status:'UPDATED'},200,body.memberId?undefined:clearSessionCookie());
 }catch(error){
  if(action==='login'&&((error instanceof LoginError&&error.code==='UNAUTHORIZED')||(error instanceof VerificationError&&['INVALID_CODE','INVALID_PROOF'].includes(error.code))))return json({error:'Unauthorized'},401);
  return authError(error);
 }
}
