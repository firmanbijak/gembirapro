import { authError } from "../auth/http.ts";
import { VoucherPurchaseError } from "../vouchers/purchase-primitives.ts";
import type { getManualPaymentRuntime } from "./environment.ts";
import { ManualPaymentError } from "./private-data.ts";
import { MAX_PROOF_BYTES } from "./proof-storage.ts";
import type { BankInput,DecisionInput } from "./manual-bank.ts";

type Action='banks'|'bank-management'|'orders'|'order'|'proof'|'decision';
const json=(body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store','Vary':'Cookie'}});
async function readBody(request:Request,limit:number){
  const length=request.headers.get('content-length');
  if(length&&(!/^[0-9]+$/.test(length)||Number(length)>limit))throw new ManualPaymentError('INVALID_INPUT');
  if(!request.body)throw new ManualPaymentError('INVALID_INPUT');
  const reader=request.body.getReader();const parts:Uint8Array[]=[];let size=0;
  try{for(;;){const next=await reader.read();if(next.done)break;size+=next.value.length;
    if(size>limit){await reader.cancel();throw new ManualPaymentError('INVALID_INPUT');}parts.push(next.value);}}
  finally{reader.releaseLock();}
  return Buffer.concat(parts);
}
async function fields(request:Request,allowed:string[],required:string[]){
  if(request.headers.get('content-type')?.split(';')[0].trim()!=='application/json')throw new ManualPaymentError('INVALID_INPUT');
  let value:Record<string,unknown>;
  try{value=JSON.parse((await readBody(request,8192)).toString());}catch{throw new ManualPaymentError('INVALID_INPUT');}
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!allowed.includes(k))
    ||required.some(k=>!(k in value)))throw new ManualPaymentError('INVALID_INPUT');
  return value;
}
export async function handleManualPayment(request:Request,action:Action,orderId:string|undefined,getRuntime:typeof getManualPaymentRuntime):Promise<Response>{
  try{
    if(!['GET','POST'].includes(request.method))return json({error:'Method not allowed'},405);
    if(action==='bank-management'&&request.method!=='GET')return json({error:'Method not allowed'},405);
    if((action==='decision'&&request.method!=='POST')||(action==='order'&&request.method!=='GET'))return json({error:'Method not allowed'},405);
    const {service,origin,auth}=getRuntime();const cookie=request.headers.get('cookie');
    if(request.method==='POST'&&(request.headers.get('origin')!==origin||request.headers.get('sec-fetch-site')==='cross-site'))throw new ManualPaymentError('FORBIDDEN');
    await auth.authenticate(cookie); // Deny before buffering uploads; core checks ownership again in its transaction.
    if(request.method==='GET'){
      if(action==='bank-management')return json(await service.listManagedBanks(cookie));
      if(action==='banks')return json(await service.listBanks(cookie));
      if(action==='orders')return json(await service.listOrders(cookie,new URL(request.url).searchParams.get('afterId')??'0'));
      if(action==='order')return json(await service.getOrder(cookie,orderId??''));
      if(action==='proof'){
        const proof=await service.readProof(cookie,orderId??'');
        return new Response(new Uint8Array(proof.bytes),{headers:{'Content-Type':'application/octet-stream','Content-Disposition':`attachment; filename="payment-proof.${proof.contentType==='image/png'?'png':'jpg'}"`,
          'X-Content-Type-Options':'nosniff','Cache-Control':'no-store','Vary':'Cookie'}});
      }
    }
    if(action==='banks'){
      const keys=['code','bankCode','bankName','accountNumber','holderName','enabled','reason'];
      return json(await service.configureBank(cookie,await fields(request,keys,keys) as BankInput));
    }
    if(action==='orders'){
      const keys=['groupId','bankAccountId','idempotencyKey'];
      return json(await service.createOrder(cookie,await fields(request,keys,keys) as {groupId:string;bankAccountId:string;idempotencyKey:string}));
    }
    if(action==='proof')return json(await service.submitProof(cookie,orderId??'',{bytes:await readBody(request,MAX_PROOF_BYTES),
      contentType:request.headers.get('content-type')??'',idempotencyKey:request.headers.get('idempotency-key')??''}));
    if(action==='decision')return json(await service.decide(cookie,orderId??'',await fields(request,
      ['decision','reason','idempotencyKey','bankAccountId','statementRef','transactionRef','amountIdr'],['decision','reason','idempotencyKey']) as DecisionInput));
    return json({error:'Method not allowed'},405);
  }catch(error){
    if(error instanceof ManualPaymentError){
      const status={INVALID_INPUT:400,FORBIDDEN:403,MFA_REQUIRED:403,NOT_FOUND:404,CONFLICT:409,UNAVAILABLE:503}[error.code];
      return json({error:error.code},status);
    }
    if(error instanceof VoucherPurchaseError){
      const status={INVALID_INPUT:400,FORBIDDEN:403,MFA_REQUIRED:403,GROUP_UNAVAILABLE:422,IDEMPOTENCY_CONFLICT:409,PAYMENT_REJECTED:422,UNAVAILABLE:503}[error.code];
      return json({error:error.code},status);
    }
    return authError(error); // Generic for storage/DB/provider failures; never return diagnostics or private values.
  }
}
