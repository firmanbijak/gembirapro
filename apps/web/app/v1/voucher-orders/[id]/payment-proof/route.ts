import { getManualPaymentRuntime } from "@/lib/payments/environment";
import { handleManualPayment } from "@/lib/payments/http";
export const runtime="nodejs";
export async function GET(request:Request,context:{params:Promise<{id:string}>}){
  return handleManualPayment(request,'proof',(await context.params).id,getManualPaymentRuntime);
}
export async function POST(request:Request,context:{params:Promise<{id:string}>}){
  return handleManualPayment(request,'proof',(await context.params).id,getManualPaymentRuntime);
}
