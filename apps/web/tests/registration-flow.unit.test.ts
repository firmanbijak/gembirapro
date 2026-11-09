import assert from "node:assert/strict";
import test from "node:test";
import { validateFlowDraft, FlowError } from "../lib/registration/flow.ts";
import { authorizedVoucherOwner, withSessionVoucherUse } from "../lib/registration/voucher-authorization.ts";
import type { createLoginService } from "../lib/auth/service.ts";

test('registration draft rejects browser authority claims, invalid IDs and incomplete shipping',()=>{
  const draft={mode:'referral',ref:'hp001',voucherId:'1',packageCode:'TEST',email:'test@example.test',
    recipient:{name:' Synthetic ',phone:'123456',address:' Test street\nTest city '}};
  const value=validateFlowDraft(draft);assert.equal(value.ref,'HP001');assert.equal(value.recipient.name,'Synthetic');
  for(const invalid of [{...draft,verified:true},{...draft,ownerId:'2'},{...draft,sponsorCode:'HP002'},
    {...draft,voucherId:1},{...draft,voucherId:'9999999999999999999'},{...draft,email:'invalid'},
    {...draft,recipient:{...draft.recipient,address:''}}])assert.throws(()=>validateFlowDraft(invalid));
  assert.throws(()=>validateFlowDraft(null),FlowError);
});
test('session voucher capability cannot be forged, serialized or reused after transaction callback',async()=>{
  let status='Aktif';
  const db={async query(sql:string,values:string[]){
    assert.match(sql,/SELECT status FROM members/);assert.deepEqual(values,['42']);
    return {rows:[{status}]};
  }};
  const auth={async withSession(_cookie:unknown,action:Parameters<ReturnType<typeof createLoginService>['withSession']>[1]){
    return action(db as never,{memberId:'42',role:'Member',freshMfa:false});
  }} as Pick<ReturnType<typeof createLoginService>,'withSession'>;
  let escaped:Parameters<typeof authorizedVoucherOwner>[0]|undefined;
  await withSessionVoucherUse(auth,null,async(_db,capability)=>{
    assert.equal(authorizedVoucherOwner(capability),'42');escaped=capability;
    assert.throws(()=>authorizedVoucherOwner(JSON.parse(JSON.stringify(capability))));
  });
  assert.throws(()=>authorizedVoucherOwner(escaped!));
  status='Suspend';
  await assert.rejects(withSessionVoucherUse(auth,null,async()=>assert.fail('Suspended member cannot receive a capability')));
});
