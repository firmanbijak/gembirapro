import { after } from 'next/server';
import { getMemberAccessRuntime } from '../../../../../lib/auth/member-access-environment';
import { handleMemberAccess } from '../../../../../lib/auth/member-access-http';
export const runtime='nodejs';
export async function POST(request:Request,{params}:{params:Promise<{action:string}>}){
 const {action}=await params;let loaded:ReturnType<typeof getMemberAccessRuntime>|undefined;
 const response=await handleMemberAccess(request,action,()=>loaded??=getMemberAccessRuntime());
 if((action==='request'||action==='email-request'||action==='password-request')&&response.status===202&&loaded){
  const service=loaded.service;after(async()=>{try{await service.dispatch(5);}catch{/* Durable queue; no code, destination or provider logs. */}});
 }
 return response;
}
