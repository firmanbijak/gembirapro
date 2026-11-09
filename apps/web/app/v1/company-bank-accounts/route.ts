import { getManualPaymentRuntime } from "@/lib/payments/environment";
import { handleManualPayment } from "@/lib/payments/http";
export const runtime="nodejs";
export const GET=(request:Request)=>handleManualPayment(request,'banks',undefined,getManualPaymentRuntime);
export const POST=(request:Request)=>handleManualPayment(request,'banks',undefined,getManualPaymentRuntime);
