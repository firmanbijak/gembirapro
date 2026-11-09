import { getRegistrationFlowRuntime } from "@/lib/registration/flow-environment";
import { handleRegistrationFlow } from "@/lib/registration/flow-http";

export const runtime="nodejs";
async function handle(request:Request,context:{params:Promise<{action:string}>}){
  return handleRegistrationFlow(request,(await context.params).action,getRegistrationFlowRuntime);
}
export const GET=handle;
export const POST=handle;
