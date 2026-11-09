import { getLoginRuntime } from "../auth/environment.ts";
import { getPool } from "../member-api/postgres.ts";
import { createSmtpMessageAdapter } from "../verification/smtp.ts";
import { createManualBankService } from "./manual-bank.ts";
import { createPrivateProofStorage } from "./proof-storage.ts";
import { createTransactionNotifier,unavailableNoticeAdapter,type NoticeAdapter } from "./notifications.ts";
import { ManualPaymentError } from "./private-data.ts";

export function getManualPaymentRuntime(){
  const env=process.env;const secret=env.HEPIPRO_MANUAL_PAYMENT_SECRET;const codeSecret=env.HEPIPRO_VOUCHER_CODE_SECRET;
  const directory=env.HEPIPRO_PAYMENT_PROOF_DIR;
  if(!secret||!codeSecret||!directory)throw new ManualPaymentError('UNAVAILABLE');
  const auth=getLoginRuntime();const pool=getPool();
  const email:NoticeAdapter={async send(message){
    const required=(key:string)=>{const value=env[key];if(!value)throw new ManualPaymentError('UNAVAILABLE');return value;};
    const mode=required('HEPIPRO_SMTP_MODE');if(mode!=='tls'&&mode!=='starttls')throw new ManualPaymentError('UNAVAILABLE');
    await createSmtpMessageAdapter({host:required('HEPIPRO_SMTP_HOST'),port:Number(required('HEPIPRO_SMTP_PORT')),mode,
      username:required('HEPIPRO_SMTP_USER'),password:required('HEPIPRO_SMTP_PASSWORD'),from:required('HEPIPRO_SMTP_FROM'),
      timeoutMs:Number(required('HEPIPRO_SMTP_TIMEOUT_MS'))}).send(message);
  }};
  const notifier=createTransactionNotifier({pool,secret,email,whatsapp:unavailableNoticeAdapter});
  return {auth:auth.service,origin:auth.origin,notifier,service:createManualBankService({pool,auth:auth.service,codeSecret,
    privateSecret:secret,storage:createPrivateProofStorage(directory),notifier})};
}
