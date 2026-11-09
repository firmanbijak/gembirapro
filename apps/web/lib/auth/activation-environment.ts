import { getPool } from '../member-api/postgres.ts';
import { getLoginRuntime } from './environment.ts';
import { createLoginActivationService, ActivationError } from './activation.ts';
import { createSmtpMessageAdapter } from '../verification/smtp.ts';

export function getLoginActivationRuntime() {
  const env=process.env, auth=getLoginRuntime();
  const required=(key:string)=>{const value=env[key];if(!value)throw new ActivationError('UNAVAILABLE');return value;};
  const integer=(key:string)=>{const value=Number(required(key));if(!Number.isSafeInteger(value)||value<1)throw new ActivationError('UNAVAILABLE');return value;};
  return {origin:auth.origin,service:createLoginActivationService({pool:getPool(),origin:auth.origin,
    secret:required('HEPIPRO_AUTH_SECRET'),fingerprintSecret:required('HEPIPRO_VERIFICATION_FINGERPRINT_SECRET'),
    policy:{lifetimeSeconds:integer('HEPIPRO_VERIFICATION_PROCESS_SECONDS'),passwordMinLength:integer('HEPIPRO_PASSWORD_MIN_LENGTH'),
      cooldownSeconds:integer('HEPIPRO_OTP_COOLDOWN_SECONDS'),windowSeconds:integer('HEPIPRO_OTP_WINDOW_SECONDS'),
      accountLimit:integer('HEPIPRO_OTP_SEND_LIMIT'),globalLimit:integer('HEPIPRO_LOGIN_GLOBAL_LIMIT')},
    email:{async send(message){
      const mode=required('HEPIPRO_SMTP_MODE');if(mode!=='tls'&&mode!=='starttls')throw new ActivationError('UNAVAILABLE');
      await createSmtpMessageAdapter({host:required('HEPIPRO_SMTP_HOST'),port:integer('HEPIPRO_SMTP_PORT'),mode,
        username:required('HEPIPRO_SMTP_USER'),password:required('HEPIPRO_SMTP_PASSWORD'),from:required('HEPIPRO_SMTP_FROM'),
        timeoutMs:integer('HEPIPRO_SMTP_TIMEOUT_MS')}).send(message);
    }},
  })};
}
