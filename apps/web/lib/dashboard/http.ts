import { authError } from '../auth/http.ts';
import { LoginError } from '../auth/primitives.ts';
import type { createMemberDashboard } from './service.ts';
type Runtime={origin:string;service:ReturnType<typeof createMemberDashboard>};
export async function handleDashboard(request:Request,action:'read'|'transfer',runtime:()=>Runtime){
  try{
    const {service,origin}=runtime();const cookie=request.headers.get('cookie');
    let result:unknown;
    if(action==='read'){
      if(request.method!=='GET')return new Response(null,{status:405});
      const url=new URL(request.url);if([...url.searchParams.keys()].some(k=>k!=='afterId'))throw new LoginError('INVALID_INPUT');
      result=await service.read(cookie,url.searchParams.get('afterId')??undefined);
    }else{
      if(request.method!=='POST')return new Response(null,{status:405});
      if(request.headers.get('origin')!==origin||request.headers.get('sec-fetch-site')==='cross-site')throw new LoginError('FORBIDDEN');
      if(!request.headers.get('content-type')?.startsWith('application/json')||!request.body)throw new LoginError('INVALID_INPUT');
      const reader=request.body.getReader();const chunks:Uint8Array[]=[];let size=0;
      try{for(;;){const part=await reader.read();if(part.done)break;size+=part.value.length;if(size>8192){await reader.cancel();throw new LoginError('INVALID_INPUT');}chunks.push(part.value);}}finally{reader.releaseLock();}
      let body;try{body=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw new LoginError('INVALID_INPUT');}
      if(!body||Array.isArray(body)||Object.keys(body).sort().join(',')!=='idempotencyKey,recipientCode,voucherIds')throw new LoginError('INVALID_INPUT');
      result=await service.transfer(cookie,body);
    }
    return Response.json(result,{headers:{'Cache-Control':'no-store','Vary':'Cookie'}});
  }catch(error){return authError(error);}
}
