import { authError } from '../auth/http.ts';
import { LoginError } from '../auth/primitives.ts';
import { IdentityConflict,type createMemberIdentity } from './identity.ts';
export async function handleMemberIdentity(request:Request,runtime:()=>{origin:string;service:ReturnType<typeof createMemberIdentity>}){
 const headers={'Cache-Control':'no-store','Vary':'Cookie','Referrer-Policy':'no-referrer'};
 try{
  if(!['GET','POST'].includes(request.method))return Response.json({error:'Method not allowed'},{status:405,headers});
  const {service,origin}=runtime(),cookie=request.headers.get('cookie');
  if(request.method==='GET')return Response.json(await service.read(cookie),{headers});
  if(request.headers.get('origin')!==origin||request.headers.get('sec-fetch-site')==='cross-site')throw new LoginError('FORBIDDEN');
  if(request.headers.get('content-type')?.split(';')[0]!=='application/json'||!request.body)throw new LoginError('INVALID_INPUT');
  const reader=request.body.getReader();let length=0;const chunks:Uint8Array[]=[];
  try{for(;;){const part=await reader.read();if(part.done)break;length+=part.value.length;if(length>512){await reader.cancel();throw new LoginError('INVALID_INPUT');}chunks.push(part.value);}}finally{reader.releaseLock();}
  let value;try{value=JSON.parse(Buffer.concat(chunks).toString());}catch{throw new LoginError('INVALID_INPUT');}
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).join(',')!=='nik')throw new LoginError('INVALID_INPUT');
  return Response.json(await service.save(cookie,value.nik),{headers});
 }catch(error){if(error instanceof IdentityConflict)return Response.json({error:'NIK tidak dapat disimpan. Periksa data atau hubungi bantuan.'},{status:409,headers});return authError(error);}
}
