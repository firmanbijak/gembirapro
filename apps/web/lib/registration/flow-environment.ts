import { getMemberAccessRuntime } from '../auth/member-access-environment.ts';
import { getPool } from "../member-api/postgres.ts";
import { getLoginRuntime } from "../auth/environment.ts";
import { getVoucherPurchaseRuntime } from "../vouchers/purchase-environment.ts";
import { verificationFromEnvironment } from "../verification/environment.ts";
import { createRegistrationFlow, FlowError } from "./flow.ts";
import { loadRegistrationTrust } from "./configuration.ts";

export async function getRegistrationFlowRuntime() {
  const auth=getLoginRuntime();const pool=getPool();
  const secret=process.env.HEPIPRO_AUTH_SECRET;const codeSecret=process.env.HEPIPRO_VOUCHER_CODE_SECRET;
  const seconds=process.env.HEPIPRO_VERIFICATION_PROCESS_SECONDS;
  if(!secret||!codeSecret||!seconds||!/^\d+$/.test(seconds))throw new FlowError('UNAVAILABLE');
  const trust=await loadRegistrationTrust(pool).catch((error:unknown)=>{
    if(error&&typeof error==='object'&&'code' in error&&error.code==='42P01')return undefined;
    throw error;
  });
  return {origin:auth.origin,contextSeconds:Number(seconds),service:createRegistrationFlow({directRedeem:true,directSubmission:true,pool,auth:auth.service,onboarding:getMemberAccessRuntime().service,
    wallet:getVoucherPurchaseRuntime(),secret,codeSecret,contextSeconds:Number(seconds),
    verification:()=>verificationFromEnvironment(pool,process.env,'registration'),trust,
    // Publishing policy is not a public release. Keep production activation
    // closed until the real records and deployment prerequisites are verified.
    closed:true,
  })};
}
