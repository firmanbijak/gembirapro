import { AddressError } from "../addresses/service.ts";
import { authError } from "../auth/http.ts";
import { RegistrationError } from "./registration.ts";
import { ShippingValidationError } from "./shipping.ts";
import { FlowError } from "./flow.ts";
import type { getRegistrationFlowRuntime } from "./flow-environment.ts";

const cookieName='__Host-hepipro-registration';
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','Vary':'Cookie'}});
function context(request:Request){
  const values=(request.headers.get('cookie')??'').split(';').map(v=>v.trim()).filter(v=>v.startsWith(cookieName+'='));
  if(values.length!==1)throw new FlowError('STALE_FLOW');return values[0].slice(cookieName.length+1);
}
async function fields(request:Request){
  if(request.headers.get('content-type')?.split(';')[0]!=='application/json'||!request.body)throw new FlowError('INVALID_INPUT');
  const reader=request.body.getReader();const chunks:Uint8Array[]=[];let size=0;
  try{for(;;){const part=await reader.read();if(part.done)break;size+=part.value.length;
      if(size>32768){await reader.cancel();throw new FlowError('INVALID_INPUT');}chunks.push(part.value);}}
  finally{reader.releaseLock();}
  try{const value=JSON.parse(Buffer.concat(chunks).toString());
    if(!value||typeof value!=='object'||Array.isArray(value))throw new Error();return value as Record<string,unknown>;
  }catch{throw new FlowError('INVALID_INPUT');}
}
type Runtime=Awaited<ReturnType<typeof getRegistrationFlowRuntime>>;
export async function handleRegistrationFlow(request:Request,action:string,getRuntime:()=>Runtime|Promise<Runtime>):Promise<Response>{
  try{
    if(!['choices','voucher-choices','address-choices','grant-choices','resume','start','send','verify','manual','status','finish','complete','submit'].includes(action))return json({error:'NOT_FOUND'},404);
    if(request.method!==(action==='choices'?'GET':'POST'))return json({error:'METHOD_NOT_ALLOWED'},405);
    const {service,origin,contextSeconds}=await getRuntime();const cookie=request.headers.get('cookie');
    if(action==='choices'){
      const url=new URL(request.url);
      return json(await service.choices(cookie,url.searchParams.get('mode')??'referral',url.searchParams.get('ref')??'',url.searchParams.get('after')??undefined));
    }
    if(request.headers.get('origin')!==origin||request.headers.get('sec-fetch-site')==='cross-site')throw new FlowError('FORBIDDEN');
    if(action==='address-choices'){
      const body=await fields(request);
      if(Object.keys(body).join(',')!=='query')throw new FlowError('INVALID_INPUT');
      return json(await service.addressChoices(body.query));
    }
    if(action==='voucher-choices'){
      service.requireTrust();
      const body=await fields(request);
      if(Object.keys(body).sort().join(',')!=='code,mode,ref'||typeof body.code!=='string'||typeof body.mode!=='string'||typeof body.ref!=='string')throw new FlowError('INVALID_INPUT');
      return json(await service.directChoices(cookie,body.code,body.mode,body.ref));
    }
    if(action==='grant-choices'){
      if(service.directRedeem)throw new FlowError('FORBIDDEN');
      const value=await fields(request);
      if(Object.keys(value).sort().join(',')!=='authorization,email,ref'||typeof value.authorization!=='string'||typeof value.email!=='string'||typeof value.ref!=='string')throw new FlowError('INVALID_INPUT');
      return json(await service.grantChoices(value.authorization,value.email,value.ref));
    }
    service.requireTrust(); // Every mutation fails closed in the production factory.
    const body=await fields(request);
    if(action==='submit'){
      if(Object.keys(body).sort().join(',')!=='accepted,draft,idempotencyKey,redeemCode'
        ||typeof body.redeemCode!=='string'||typeof body.idempotencyKey!=='string')throw new FlowError('INVALID_INPUT');
      return json(await service.submit(cookie,body.draft,body.redeemCode,body.idempotencyKey,body.accepted));
    }
    if(service.directSubmission)throw new FlowError('FORBIDDEN');
    if(action==='resume'){
      if(Object.keys(body).join(',')!=='confirmation'||typeof body.confirmation!=='string')throw new FlowError('INVALID_INPUT');
      const resumed=await service.resume(body.confirmation);const response=json({draft:resumed.draft,choices:resumed.choices});
      response.headers.set('Set-Cookie',`${cookieName}=${resumed.token}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${contextSeconds}`);
      return response;
    }
    const keys=action==='finish'?['draft','accepted']:action==='verify'||action==='complete'?['draft','code']:
      action==='manual'?['draft','reason','evidenceRef']:action==='start'&&'redeemCode' in body?['draft','redeemCode']:action==='start'&&'authorization' in body?['draft','authorization']:['draft'];
    if(Object.keys(body).sort().join(',')!==keys.sort().join(','))throw new FlowError('INVALID_INPUT');
    let token:string|undefined;let result:unknown;
    if(action==='start'){
      if(service.directRedeem&&'authorization' in body)throw new FlowError('INVALID_INPUT');
      if('authorization' in body&&typeof body.authorization!=='string')throw new FlowError('INVALID_INPUT');
      if('redeemCode' in body&&typeof body.redeemCode!=='string')throw new FlowError('INVALID_INPUT');
      token=await service.start(cookie,body.draft,(body.redeemCode??body.authorization) as string|undefined);result={status:'Ready'};
    }
    else if(action==='finish')result=await service.finish(cookie,context(request),body.draft,body.accepted);
    else if(action==='complete')result=await service.complete(cookie,context(request),body.draft,body.code);
    else{
      const verified=await service.verify(cookie,context(request),body.draft,action as 'send'|'verify'|'manual'|'status',body);
      token='token' in verified?verified.token:undefined;result={status:verified.status};
    }
    const response=json(result);
    if(token)response.headers.set('Set-Cookie',`${cookieName}=${token}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${contextSeconds}`);
    return response;
  }catch(error){
    if(error instanceof FlowError){const statuses={INVALID_INPUT:400,UNAVAILABLE:503,SPONSOR_UNAVAILABLE:422,FORBIDDEN:403,STALE_FLOW:409};return json({error:error.code},statuses[error.code]);}
    if(error instanceof RegistrationError)return json({error:error.code},error.code==='IDEMPOTENCY_CONFLICT'?409:422);
    if(error instanceof AddressError)return json({error:'INVALID_ADDRESS'},400);
    if(error instanceof ShippingValidationError)return json({error:'INVALID_INPUT'},400);
    return authError(error);
  }
}
