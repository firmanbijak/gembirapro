import { getManualPaymentRuntime } from "@/lib/payments/environment";
import { handleManualPayment } from "@/lib/payments/http";
export const runtime="nodejs";
export async function GET(request:Request,context:{params:Promise<{id:string}>}){
  return handleManualPayment(request,'order',(await context.params).id,getManualPaymentRuntime);
}
