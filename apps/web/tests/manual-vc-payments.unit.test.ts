import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp,chmod,rm,symlink } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { validateBank } from "../lib/payments/manual-bank.ts";
import { seal,unseal,ManualPaymentError } from "../lib/payments/private-data.ts";
import { validateProof,createPrivateProofStorage,MAX_PROOF_BYTES } from "../lib/payments/proof-storage.ts";
import { renderNotice } from "../lib/payments/notifications.ts";
import { handleManualPayment } from "../lib/payments/http.ts";
import type { getManualPaymentRuntime } from "../lib/payments/environment.ts";

test('bank configuration requires explicit account data; encrypted fields bind key, purpose and subject',()=>{
  const value={code:'TEST',bankCode:'TEST',bankName:'Test bank',accountNumber:'000111222',holderName:'Synthetic company',enabled:true,reason:'Synthetic'};
  assert.equal(validateBank(value).accountNumber,value.accountNumber);
  assert.throws(()=>validateBank({...value,accountNumber:''}),ManualPaymentError);
  assert.throws(()=>validateBank({...value,reason:''}),ManualPaymentError);
  const key=randomBytes(48).toString('hex');const raw=Buffer.from(JSON.stringify(value));const encrypted=seal(key,'bank','TEST:1',raw);
  assert.equal(encrypted.includes(Buffer.from(value.accountNumber)),false);assert.deepEqual(unseal(key,'bank','TEST:1',encrypted),raw);
  assert.throws(()=>unseal(key,'notice','TEST:1',encrypted),ManualPaymentError);
  assert.throws(()=>unseal(key,'bank','TEST:2',encrypted),ManualPaymentError);
});
test('proof upload rejects active document types, forged MIME and oversized content',()=>{
  const png=Buffer.from([137,80,78,71,13,10,26,10]);validateProof(png,'image/png');
  for(const [bytes,type] of [[Buffer.from('<script>attack</script>'),'image/png'],[png,'application/pdf'],[Buffer.alloc(MAX_PROOF_BYTES+1),'image/jpeg']] as const){
    assert.throws(()=>validateProof(bytes,type),ManualPaymentError);
  }
});
test('private proof storage is owner-only, prevents overwrite/path traversal/symlink reads',async()=>{
  const dir=await mkdtemp('/tmp/hepipro-proof-unit-');
  try{
    const store=createPrivateProofStorage(dir);const key='12345678-1234-4234-8234-123456789abc';const value=randomBytes(40);
    await store.write(key,value);assert.deepEqual(await store.read(key),value);await assert.rejects(store.write(key,value));
    await assert.rejects(store.read('../private'));
    await store.remove(key);await symlink('/etc/hostname',path.join(dir,key+'.bin'));await assert.rejects(store.read(key));
    await chmod(dir,0o755);await assert.rejects(store.read(key));
  }finally{await rm(dir,{recursive:true,force:true});}
});
test('notification templates contain order reference and event only, never bank, proof or VC codes',()=>{
  for(const event of ['ORDER_CREATED','PAYMENT_SUBMITTED','PAYMENT_APPROVED','PAYMENT_REJECTED','VOUCHERS_ISSUED'] as const){
    const message=renderNotice(event,'123','450000');assert.ok(message.text.includes('123'));assert.ok(message.text.includes('450000'));
    assert.ok(message.subject.startsWith('HepiPro - Order PIN #'));
    assert.equal(/\b(?:VC|voucher)\b/i.test(message.subject+' '+message.text),false);
    assert.equal(message.text.includes('000111222'),false);assert.equal(message.subject.includes('\n'),false);
  }
});
test('HTTP denies cross-site mutations, privileged input and unauthenticated uploads before reading body',async()=>{
  let calls=0;const denied=()=>{throw new ManualPaymentError('FORBIDDEN');};
  const runtime=(()=>({origin:'https://hepipro.test',auth:{async authenticate(){calls++;}},service:{configureBank:denied}})) as unknown as typeof getManualPaymentRuntime;
  const request=(body:string,origin='https://hepipro.test')=>new Request('https://hepipro.test/v1/company-bank-accounts',{method:'POST',headers:{origin,'content-type':'application/json'},body});
  assert.equal((await handleManualPayment(request('{}','https://evil.test'),'banks',undefined,runtime)).status,403);assert.equal(calls,0);
  assert.equal((await handleManualPayment(request('{"verified":true}'),'banks',undefined,runtime)).status,400);
  const absent=(()=>({origin:'https://hepipro.test',auth:{async authenticate(){throw new ManualPaymentError('FORBIDDEN');}}})) as unknown as typeof getManualPaymentRuntime;
  const oversized=new Request('https://hepipro.test/proof',{method:'POST',headers:{origin:'https://hepipro.test','content-type':'image/png'},body:Buffer.alloc(MAX_PROOF_BYTES+1)});
  assert.equal((await handleManualPayment(oversized,'proof','1',absent)).status,403);
  assert.equal((await handleManualPayment(request('{}'),'banks',undefined,()=>{throw new Error('private-secret-must-not-appear');})).status,503);
});
