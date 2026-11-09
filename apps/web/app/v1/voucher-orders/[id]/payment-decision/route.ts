import { getManualPaymentRuntime } from "@/lib/payments/environment";
import { handleManualPayment } from "@/lib/payments/http";
export const runtime="nodejs";
export async function POST(request:Request,context:{params:Promise<{id:string}>}){
  return handleManualPayment(request,'decision',(await context.params).id,getManualPaymentRuntime);
}
