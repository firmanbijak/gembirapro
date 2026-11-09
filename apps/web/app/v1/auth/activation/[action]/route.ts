import { after } from 'next/server';
import { getLoginActivationRuntime } from '../../../../../lib/auth/activation-environment';
import { handleLoginActivation } from '../../../../../lib/auth/activation-http';
export const runtime='nodejs';
export async function POST(request:Request,{params}:{params:Promise<{action:string}>}){
 const {action}=await params;
 let active:ReturnType<typeof getLoginActivationRuntime>|undefined;
 const response=await handleLoginActivation(request,action,()=>active??=getLoginActivationRuntime());
 if(action==='resend'&&response.status===202&&active){
  const service=active.service;
  after(async()=>{try{await service.dispatch(1);}catch{/* Queue remains durable; never log addresses or tokens. */}});
 }
 return response;
}
