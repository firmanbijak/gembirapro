import { authError } from '../auth/http.ts';
import { FlowError } from '../registration/flow.ts';
import { LoginError } from '../auth/primitives.ts';
import { VoucherPurchaseError } from '../vouchers/purchase-primitives.ts';
import { ManualPaymentError } from '../payments/private-data.ts';
import type { createSuperadminOperations } from './service.ts';
type Runtime={origin:string;service:ReturnType<typeof createSuperadminOperations>};
export async function handleSuperadmin(request:Request,getRuntime:()=>Runtime){
 try{
  const {service,origin}=getRuntime();const cookie=request.headers.get('cookie');let result:unknown;
  if(request.method==='GET'){
   const url=new URL(request.url);if([...url.searchParams.keys()].some(k=>k!=='memberCode'))throw new LoginError('INVALID_INPUT');
   result=await service.read(cookie,url.searchParams.get('memberCode')??'');
  }else if(request.method==='POST'){
   if(request.headers.get('origin')!==origin||request.headers.get('sec-fetch-site')==='cross-site')throw new LoginError('FORBIDDEN');
   if(request.headers.get('content-type')?.split(';')[0]!=='application/json'||!request.body)throw new LoginError('INVALID_INPUT');
   const reader=request.body.getReader(),chunks:Uint8Array[]=[];let size=0;
   try{for(;;){const r=await reader.read();if(r.done)break;size+=r.value.length;if(size>16384){await reader.cancel();throw new LoginError('INVALID_INPUT');}chunks.push(r.value);}}finally{reader.releaseLock();}
   let value;try{value=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw new LoginError('INVALID_INPUT');}
   if(!value||typeof value!=='object'||Array.isArray(value))throw new LoginError('INVALID_INPUT');
   result=await service.write(cookie,value);
  }else return new Response(null,{status:405});
  return Response.json(result,{headers:{'Cache-Control':'no-store','Vary':'Cookie'}});
 }catch(error){
  if(error instanceof FlowError)return Response.json({error:error.code},{status:error.code==='FORBIDDEN'?403:error.code==='INVALID_INPUT'?400:503,headers:{'Cache-Control':'no-store','Vary':'Cookie'}});
  if(error instanceof ManualPaymentError||error instanceof VoucherPurchaseError){
   const code=error.code;const status=code==='INVALID_INPUT'?400:code==='FORBIDDEN'||code==='MFA_REQUIRED'?403:code==='NOT_FOUND'?404:code==='CONFLICT'||code==='IDEMPOTENCY_CONFLICT'?409:503;
   return Response.json({error:code},{status,headers:{'Cache-Control':'no-store','Vary':'Cookie'}});
  }
  return authError(error);
 }
}
