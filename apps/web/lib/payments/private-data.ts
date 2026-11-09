import { createCipheriv,createDecipheriv,createHmac,randomBytes } from "node:crypto";

export class ManualPaymentError extends Error {
  readonly code: "INVALID_INPUT"|"FORBIDDEN"|"MFA_REQUIRED"|"NOT_FOUND"|"CONFLICT"|"UNAVAILABLE";
  constructor(code:ManualPaymentError["code"]){super(code);this.code=code;}
}
export function privateHash(secret:string,purpose:string,value:string):Buffer {
  if(Buffer.byteLength(secret)<32)throw new ManualPaymentError("UNAVAILABLE");
  return createHmac('sha256',secret).update(JSON.stringify([purpose,value])).digest();
}
export function seal(secret:string,purpose:string,subject:string,value:Buffer):Buffer {
  const iv=randomBytes(12);const cipher=createCipheriv('aes-256-gcm',privateHash(secret,'key',purpose),iv);
  cipher.setAAD(Buffer.from(subject));const bytes=Buffer.concat([cipher.update(value),cipher.final()]);
  return Buffer.concat([iv,cipher.getAuthTag(),bytes]);
}
export function unseal(secret:string,purpose:string,subject:string,value:Buffer):Buffer {
  try{
    const decipher=createDecipheriv('aes-256-gcm',privateHash(secret,'key',purpose),value.subarray(0,12));
    decipher.setAAD(Buffer.from(subject));decipher.setAuthTag(value.subarray(12,28));
    return Buffer.concat([decipher.update(value.subarray(28)),decipher.final()]);
  }catch{throw new ManualPaymentError('UNAVAILABLE');}
}
export function text(value:unknown,max=1000):asserts value is string {
  if(typeof value!=='string'||!value.trim()||Buffer.byteLength(value)>max||/[\r\n\0]/.test(value))throw new ManualPaymentError('INVALID_INPUT');
}
export function idempotencyKey(value:unknown):asserts value is string {
  if(typeof value!=='string'||!/^[A-Za-z0-9._:-]{8,128}$/.test(value))throw new ManualPaymentError('INVALID_INPUT');
}
