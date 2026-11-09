import { getPool } from '../../../lib/member-api/postgres.ts';
import { getLoginRuntime } from '../../../lib/auth/environment.ts';
import { authError } from '../../../lib/auth/http.ts';
import { LoginError } from '../../../lib/auth/primitives.ts';
import { createPinRepeatOrder } from '../../../lib/vouchers/pin-repeat-order.ts';

export const runtime='nodejs';
export async function GET(request:Request){
  try{
    const login=getLoginRuntime();
    const result=await createPinRepeatOrder(getPool(),login.service).choices(request.headers.get('cookie'));
    return Response.json(result,{headers:{'Cache-Control':'no-store','Vary':'Cookie'}});
  }catch(error){return authError(error);}
}
export async function POST(request:Request){
  if(process.env.HEPIPRO_PIN_RO_ENABLED!=='1')return Response.json({error:'UNAVAILABLE'},{status:503});
  try{
    const login=getLoginRuntime();
    if(request.headers.get('origin')!==login.origin||request.headers.get('sec-fetch-site')==='cross-site')
      throw new LoginError('FORBIDDEN');
    if(!request.headers.get('content-type')?.startsWith('application/json'))throw new LoginError('INVALID_INPUT');
    const raw=await request.text();if(raw.length>2048)throw new LoginError('INVALID_INPUT');
    let input:unknown;try{input=JSON.parse(raw);}catch{throw new LoginError('INVALID_INPUT');}
    if(!input||typeof input!=='object'||Array.isArray(input))throw new LoginError('INVALID_INPUT');
    const result=await createPinRepeatOrder(getPool(),login.service).usePin(request.headers.get('cookie'),
      input as Parameters<ReturnType<typeof createPinRepeatOrder>['usePin']>[1]);
    return Response.json(result,{headers:{'Cache-Control':'no-store','Vary':'Cookie'}});
  }catch(error){return authError(error);}
}
