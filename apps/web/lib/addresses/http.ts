import type { Pool } from 'pg';
import { AddressError,lookupRegions } from './service.ts';
import { registrationLookupLimit } from '../registration/request-limit.ts';
import { VerificationError } from '../verification/service.ts';

type Runtime={pool:Pool;secret:string};
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});

// Public geographic reference only. No registration, wallet or member data.
export async function handleAddressRegions(request:Request,getRuntime:()=>Runtime):Promise<Response>{
  if(request.method!=='GET')return new Response(null,{status:405,headers:{Allow:'GET'}});
  try{
    const params=new URL(request.url).searchParams,values=params.getAll('query');
    if([...params.keys()].some(key=>key!=='query')||values.length!==1||values[0].trim().length<3||values[0].length>100)throw new AddressError();
    const {pool,secret}=getRuntime();if(Buffer.byteLength(secret)<32)throw new Error('Region lookup unavailable');
    await registrationLookupLimit(pool,secret,'address');
    return json({regions:await lookupRegions(pool,values[0])});
  }catch(error){
    if(error instanceof AddressError)return json({error:'INVALID_QUERY'},400);
    if(error instanceof VerificationError&&error.code==='RATE_LIMITED')return json({error:'RATE_LIMITED'},429);
    return json({error:'UNAVAILABLE'},503);
  }
}
