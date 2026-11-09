import type { createLoginActivationService } from './activation.ts';
import { ActivationError } from './activation.ts';
import { PasswordCapacityError } from './passwords.ts';
import { VerificationError } from '../verification/service.ts';
type Runtime={origin:string;service:ReturnType<typeof createLoginActivationService>};
const json=(value:unknown,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
export async function handleLoginActivation(request:Request,action:string,getRuntime:()=>Runtime):Promise<Response>{
 try{
  if(!['activate','resend'].includes(action))return json({error:'NOT_FOUND'},404);
  if(request.method!=='POST')return json({error:'METHOD_NOT_ALLOWED'},405);
  const {origin,service}=getRuntime();
  if(request.headers.get('origin')!==origin||request.headers.get('sec-fetch-site')==='cross-site')return json({error:'FORBIDDEN'},403);
  if(request.headers.get('content-type')?.split(';')[0]!=='application/json'||!request.body)throw new ActivationError('INVALID_INPUT');
  const reader=request.body.getReader(),chunks:Uint8Array[]=[];let size=0;
  try{for(;;){const part=await reader.read();if(part.done)break;size+=part.value.length;if(size>4096){await reader.cancel();throw new ActivationError('INVALID_INPUT');}chunks.push(part.value);}}
  finally{reader.releaseLock();}
  let body:Record<string,unknown>;
  try{body=JSON.parse(Buffer.concat(chunks).toString());if(!body||typeof body!=='object'||Array.isArray(body))throw new Error();}
  catch{throw new ActivationError('INVALID_INPUT');}
  if(action==='activate'){
   if(Object.keys(body).sort().join(',')!=='password,token')throw new ActivationError('INVALID_INPUT');
   await service.activate(body.token,body.password);return json({status:'ACTIVATED'});
  }
  if(Object.keys(body).join(',')!=='email'||typeof body.email!=='string')throw new ActivationError('INVALID_INPUT');
  await service.resend(body.email);
  return json({status:'ACCEPTED'},202); // Same response for unknown, active, suspended and pending accounts.
 }catch(error){
  if(error instanceof ActivationError)return json({error:error.code==='INVALID_LINK'?'ACTIVATION_UNAVAILABLE':error.code},
    error.code==='RATE_LIMITED'?429:error.code==='INVALID_INPUT'?400:error.code==='INVALID_LINK'?422:503);
  if(error instanceof VerificationError)return json({error:'INVALID_INPUT'},400);
  if(error instanceof PasswordCapacityError)return json({error:'UNAVAILABLE'},503);
  return json({error:'UNAVAILABLE'},503);
 }
}
