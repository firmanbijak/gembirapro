import { getManualPaymentRuntime } from "@/lib/payments/environment";
import { handleManualPayment } from "@/lib/payments/http";
export const runtime="nodejs";
export const GET=(request:Request)=>handleManualPayment(request,'orders',undefined,getManualPaymentRuntime);
export const POST=(request:Request)=>handleManualPayment(request,'orders',undefined,getManualPaymentRuntime);
