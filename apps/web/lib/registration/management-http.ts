import { getLoginRuntime } from "../auth/environment.ts";
import { authError } from "../auth/http.ts";
import { getPool } from "../member-api/postgres.ts";
import { createRegistrationConfiguration } from "./configuration.ts";
import { createVoucherGrantService } from "./voucher-grants.ts";
import { FlowError } from "./flow.ts";

export async function registrationManagement(request:Request,kind:'configuration'|'grants'){
  const json=(body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store','Vary':'Cookie'}});
  try{
    const runtime=getLoginRuntime();const pool=getPool();const cookie=request.headers.get('cookie');
    if(!['GET','POST'].includes(request.method))return json({error:'METHOD_NOT_ALLOWED'},405);
    await runtime.service.authenticate(cookie);
    const config=createRegistrationConfiguration(pool,runtime.service);
    const secret=process.env.HEPIPRO_AUTH_SECRET;const seconds=Number(process.env.HEPIPRO_VERIFICATION_PROCESS_SECONDS);
    if(!secret)throw new FlowError('UNAVAILABLE');
    const grants=createVoucherGrantService({pool,auth:runtime.service,secret,lifetimeSeconds:seconds});
    if(request.method==='GET')return json(kind==='configuration'?await config.read(cookie):await grants.list(cookie));
    if(request.headers.get('origin')!==runtime.origin||request.headers.get('sec-fetch-site')==='cross-site')throw new FlowError('FORBIDDEN');
    if(request.headers.get('content-type')?.split(';')[0]!=='application/json'||!request.body)throw new FlowError('INVALID_INPUT');
    const reader=request.body.getReader();let size=0;const chunks:Uint8Array[]=[];
    try{for(;;){const r=await reader.read();if(r.done)break;size+=r.value.length;if(size>150000){await reader.cancel();throw new FlowError('INVALID_INPUT');}chunks.push(r.value);}}
    finally{reader.releaseLock();}
    let body:Record<string,unknown>;
    try{body=JSON.parse(Buffer.concat(chunks).toString());if(!body||typeof body!=='object'||Array.isArray(body))throw new Error();}catch{throw new FlowError('INVALID_INPUT');}
    if(kind==='configuration'){
      const shapes:Record<string,string[]>={consent:['kind','title','version','body','privacyTitle','privacyVersion','privacyBody','sourceRef','status','approved','reason'],settings:['kind','documentId','defaultSponsorCode','enabled','reason'],mapping:['kind','packageId','groupId','enabled','reason']};
      const keys=shapes[String(body.kind)];
      // Old clients may send the already fixed rule, never another payment path.
      const fields=Object.keys(body).filter(key=>!(body.kind==='settings'&&key==='paymentRule'&&body.paymentRule==='PAID_VC_PACKAGE')
        &&!(body.kind==='consent'&&key==='documentId'));
      if(!keys||fields.sort().join(',')!==keys.sort().join(','))throw new FlowError('INVALID_INPUT');
      return json(await config.write(cookie,body));
    }
    if(body.action==='revoke'&&Object.keys(body).sort().join(',')==='action,id'&&typeof body.id==='string')return json(await grants.revoke(cookie,body.id));
    if(body.action!=='create'||Object.keys(body).sort().join(',')!=='action,email,voucherId'||typeof body.voucherId!=='string'||typeof body.email!=='string')throw new FlowError('INVALID_INPUT');
    const grant=await grants.create(cookie,{voucherId:body.voucherId,email:body.email});
    return json({id:grant.id,expiresAt:grant.expiresAt,url:`${runtime.origin}/register?ref=${grant.referral}#grant=${grant.authorization}`});
  }catch(error){
    if(error instanceof FlowError)return json({error:error.code},error.code==='INVALID_INPUT'?400:error.code==='FORBIDDEN'?403:error.code==='SPONSOR_UNAVAILABLE'?422:503);
    return authError(error);
  }
}
