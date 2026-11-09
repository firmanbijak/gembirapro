import { getPool } from '../member-api/postgres.ts';
import { getLoginRuntime } from './environment.ts';
import { createMemberAccountAccess } from './member-access.ts';
import { SmtpDeliveryError,createSmtpMessageAdapter } from '../verification/smtp.ts';
export function getMemberAccessRuntime(){
 const env=process.env,login=getLoginRuntime();
 const required=(key:string)=>{const value=env[key];if(!value)throw new Error('Account service unavailable');return value;};
 const integer=(key:string)=>{const n=Number(required(key));if(!Number.isSafeInteger(n)||n<1)throw new Error('Invalid account policy');return n;};
 const service=createMemberAccountAccess({pool:getPool(),auth:login.service,secret:required('HEPIPRO_AUTH_SECRET'),otpSecret:required('HEPIPRO_OTP_SECRET'),
  fingerprintSecret:required('HEPIPRO_VERIFICATION_FINGERPRINT_SECRET'),passwordMinLength:integer('HEPIPRO_PASSWORD_MIN_LENGTH'),
  policy:{digits:6,processSeconds:integer('HEPIPRO_VERIFICATION_PROCESS_SECONDS'),otpSeconds:integer('HEPIPRO_OTP_SECONDS'),
   proofSeconds:integer('HEPIPRO_OTP_PROOF_SECONDS'),manualProofSeconds:integer('HEPIPRO_MANUAL_PROOF_SECONDS'),
   maxAttempts:integer('HEPIPRO_OTP_MAX_ATTEMPTS'),cooldownSeconds:integer('HEPIPRO_OTP_COOLDOWN_SECONDS'),windowSeconds:integer('HEPIPRO_OTP_WINDOW_SECONDS'),
   sendLimit:integer('HEPIPRO_OTP_SEND_LIMIT'),verifyLimit:integer('HEPIPRO_OTP_VERIFY_LIMIT'),deliveryTimeoutMs:integer('HEPIPRO_SMTP_TIMEOUT_MS')},
  email:{async send(m){
   let adapter:ReturnType<typeof createSmtpMessageAdapter>;
   try{const mode=required('HEPIPRO_SMTP_MODE');if(mode!=='tls'&&mode!=='starttls')throw new Error('Verified TLS required');
   adapter=createSmtpMessageAdapter({host:required('HEPIPRO_SMTP_HOST'),port:integer('HEPIPRO_SMTP_PORT'),mode,
    username:required('HEPIPRO_SMTP_USER'),password:required('HEPIPRO_SMTP_PASSWORD'),from:required('HEPIPRO_SMTP_FROM'),timeoutMs:integer('HEPIPRO_SMTP_TIMEOUT_MS')});}
   catch{throw new SmtpDeliveryError('NOT_ACCEPTED');}
   const text=m.kind==='PASSWORD_RECOVERY'?'Gunakan kode berikut untuk membuat password baru akun HepiPro Anda. Jika bukan Anda yang meminta, abaikan Email ini.':m.kind==='EMAIL_CHANGE'?'Verifikasi Email baru akun HepiPro Anda.':'Selamat datang di HepiPro, '+m.name+'!\nKode Member: '+m.memberCode+'\nEmail Login: '+m.destination;
   await adapter.send({destination:m.destination,subject:m.kind==='PASSWORD_RECOVERY'?'Pemulihan Password HepiPro':m.kind==='EMAIL_CHANGE'?'Verifikasi Email HepiPro':'Kode Login HepiPro',
     text:text+'\n\nKode sekali pakai: '+m.code+'\nBerlaku '+integer('HEPIPRO_OTP_SECONDS')+' detik. Jangan bagikan kode ini kepada siapa pun, termasuk sponsor.\n\nMasuk ke HepiPro: '+login.origin+(m.kind==='PASSWORD_RECOVERY'?'/forgot-password':'/login?method=code'),
     action:{label:m.kind==='PASSWORD_RECOVERY'?'Pulihkan Password':'Masuk ke HepiPro',url:login.origin+(m.kind==='PASSWORD_RECOVERY'?'/forgot-password':'/login?method=code')},messageId:m.messageId,signal:m.signal});
  }},
 });
 return {origin:login.origin,service};
}
