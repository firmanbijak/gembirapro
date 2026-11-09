import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFile,readdir } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import pg from "pg";
import { createLoginService,provisionLoginCredential } from "../lib/auth/service.ts";
import { SESSION_COOKIE } from "../lib/auth/primitives.ts";
import { testPolicy,registerVerifiedForTest } from "./helpers/verification.ts";
import { createVerificationService } from "../lib/verification/service.ts";
import { recordConsent } from "../lib/registration/consent.ts";
import { testVoucherAuthorization } from "./helpers/member-authorization.ts";
import { testRecipient } from "./helpers/shipping-recipient.ts";
import { createVoucherPurchaseService } from "../lib/vouchers/purchases.ts";
import { VoucherPurchaseError,sha256,type CompanyPaymentAdapter,type VerifiedCompanyPayment,type GroupInput } from "../lib/vouchers/purchase-primitives.ts";
import { transferVouchers } from "../lib/vouchers/transfers.ts";

const testUrl=process.env.HEPIPRO_TEST_DB_URL;
const migrationsDir=process.env.HEPIPRO_MIGRATIONS_DIR ?? path.resolve(import.meta.dirname,"../../../db/migrations");
const rejected=(code:string)=>(e:unknown)=>e instanceof VoucherPurchaseError && e.code===code;
test("company VC purchases: isolated PostgreSQL settlement, issuance, wallet and security",{skip:!testUrl,timeout:120_000},async(t)=>{
  const admin=new pg.Client({connectionString:testUrl});await admin.connect();
  let schema:string|undefined;let pool:pg.Pool|undefined;
  try{
    assert.equal((await admin.query("SELECT current_database() AS name")).rows[0].name,"hepipro_p02a_test");
    schema=`vc_purchase_${process.pid}_${randomBytes(4).toString("hex")}`;
    await admin.query(`CREATE SCHEMA ${schema}`);await admin.query(`SET search_path TO ${schema}`);
    // This rollback test owns migration 0011; later dependent migrations have their own roundtrip tests.
    for(const file of (await readdir(migrationsDir)).filter(f=>f.endsWith('.up.sql')&&f.slice(0,4)<='0011').sort())await admin.query(await readFile(path.join(migrationsDir,file),"utf8"));
    const up=await readFile(path.join(migrationsDir,"0011_voucher_purchases.up.sql"),"utf8");
    const down=await readFile(path.join(migrationsDir,"0011_voucher_purchases.down.sql"),"utf8");
    await t.test("empty migration rollback preserves legacy schema and adds no config or vouchers",async()=>{
      assert.equal((await admin.query("SELECT count(*) AS n FROM voucher_purchase_groups")).rows[0].n,"0");
      await admin.query(down);assert.equal((await admin.query("SELECT to_regclass('payments') AS name")).rows[0].name,null);
      await assert.rejects(admin.query("INSERT INTO orders(member_id,package_id,kind,status) VALUES(1,NULL,'REGISTRATION','created')"));
      await admin.query(up);
    });
    for(const file of (await readdir(migrationsDir)).filter(f=>f.endsWith('.up.sql')&&f.slice(0,4)>'0011').sort())
      await admin.query(await readFile(path.join(migrationsDir,file),'utf8'));
    pool=new pg.Pool({connectionString:testUrl,max:2,options:`-c search_path=${schema}`,statement_timeout:12_000});const db=pool;
    const messages:{challengeId:string;code:string}[]=[];
    const otp=createVerificationService({pool:db,purpose:"login_mfa",policy:testPolicy,
      otpSecret:randomBytes(48).toString("hex"),fingerprintSecret:randomBytes(48).toString("hex"),
      email:{async send(message){messages.push(message);}},whatsapp:{async send(){throw new Error('No test WA');}},
      adminAuth:{secret:"",issuer:"isolated-vc-test"}});
    const auth=createLoginService({pool:db,secret:randomBytes(48).toString("hex"),rateSecret:randomBytes(48).toString("hex"),issuer:"isolated-vc-test",
      otp,policy:{sessionSeconds:3600,pendingSeconds:300,freshMfaSeconds:300,windowSeconds:900,accountLimit:100,globalLimit:100,passwordMinLength:15}});
    const password="synthetic-purchase-test-password";
    const accounts:Record<string,{id:string;cookie:string}>={};
    for(const role of ["Member","Stokis","Master Stokis","Admin","Superadmin"]){
      const id=(await admin.query("INSERT INTO members(status) VALUES('Aktif') RETURNING id")).rows[0].id as string;
      const email=`vc-${id}@example.test`;
      await provisionLoginCredential(db,{memberId:id,email,password,enabled:true,contactVerificationRef:"synthetic-isolated-contact"},15);
      if(role==='Superadmin')await admin.query("INSERT INTO verification_superadmins(member_id,enabled) VALUES($1,true)",[id]);
      else await admin.query("UPDATE login_credentials SET role=$2 WHERE member_id=$1",[id,role]);
      const logged=await auth.login({email,password},null);let cookie=`${SESSION_COOKIE}=${logged.cookie.value}`;
      if(role==='Superadmin'){
        const sent=await auth.sendMfa(cookie);const message=messages.find(m=>m.challengeId===sent.challengeId)!;
        const complete=await auth.verifyMfa(cookie,{...sent,code:message.code,rememberDevice:false});cookie=`${SESSION_COOKIE}=${complete.cookie.value}`;
      }
      accounts[role]={id,cookie};
    }
    // Adapter attestation exists ONLY in this isolated test, never in runtime code.
    const notifications=new Map<string,VerifiedCompanyPayment>();
    const payments:CompanyPaymentAdapter={async verify(notification){
      const proof=typeof notification==='string'?notifications.get(notification):undefined;
      if(!proof)throw new VoucherPurchaseError("PAYMENT_REJECTED");return {...proof};
    }};
    const codeSecret=randomBytes(48).toString('hex');
    const service=createVoucherPurchaseService({pool:db,auth,codeSecret,payments});
    const closed=createVoucherPurchaseService({pool:db,auth,codeSecret});
    const buyer=accounts.Member;const sa=accounts.Superadmin;
    await admin.query(`INSERT INTO pin_types(code,version,name,value_idr,enabled,configured_by)
      VALUES('synthetic-equivalence',1,'Synthetic test PIN',100000,true,$1)`,[sa.id]);
    const base:GroupInput={code:"SYNTHETIC-GROUP",buyerRole:"Member",valueGroupRef:"synthetic-equivalence",minimumVouchers:2,
      voucherQuantity:3,grossTotalIdr:"300000",rebateIdr:"10000",enabled:true,reason:"Isolated test vectors, not defaults"};
    const group=await service.configureGroup(sa.cookie,base);
    let seq=0;
    async function order(groupId=group.id,cookie=buyer.cookie,key=`synthetic-order-${++seq}`){return service.createOrder(cookie,{groupId,idempotencyKey:key});}
    function proof(orderId:string,overrides:Partial<VerifiedCompanyPayment>={}){
      const token=`notification-${++seq}`;notifications.set(token,{provider:"isolated-provider",eventRef:`event-${seq}`,transactionRef:`tx-${seq}`,
        orderId,amountIdr:"290000",currency:"IDR",status:"PAID",...overrides});return token;
    }
    const count=async(name:string)=>(await admin.query(`SELECT count(*) AS n FROM ${name}`)).rows[0].n as string;
    await t.test("only live Superadmin with fresh OTP may configure; buyer roles derive from server",async()=>{
      await assert.rejects(service.configureGroup(buyer.cookie,base),rejected("FORBIDDEN"));
      await assert.rejects(service.configureGroup(null,base));
      await assert.rejects(order(group.id,accounts.Admin.cookie),rejected("FORBIDDEN"));
      await assert.rejects(order(group.id,accounts.Stokis.cookie),rejected("GROUP_UNAVAILABLE"));
      for(const role of ["Stokis","Master Stokis"] as const){
        const offer=await service.configureGroup(sa.cookie,{...base,buyerRole:role});
        assert.equal((await order(offer.id,accounts[role].cookie)).status,'payment_pending');
      }
      const sid=sa.cookie.split('=')[1].split('.')[0];
      await admin.query("UPDATE auth_sessions SET mfa_verified_at=clock_timestamp()-interval '10 minutes' WHERE id=$1",[sid]);
      await assert.rejects(service.configureGroup(sa.cookie,base),rejected("MFA_REQUIRED"));
      await admin.query("UPDATE auth_sessions SET mfa_verified_at=clock_timestamp() WHERE id=$1",[sid]);
    });
    await t.test("order uses explicit group snapshot, no price input or issuance before payment",async()=>{
      const purchase=await order();assert.equal(purchase.amountIdr,'290000');assert.equal(purchase.voucherQuantity,3);
      assert.equal(await count('vouchers'),'0');assert.equal(await count('payments'),'0');
      await assert.rejects(service.createOrder(buyer.cookie,{groupId:group.id,idempotencyKey:'synthetic-price-tamper',amountIdr:'1'} as never),rejected("INVALID_INPUT"));
      const row=(await admin.query("SELECT kind,package_id FROM orders WHERE id=$1",[purchase.orderId])).rows[0];
      assert.equal(row.kind,'VOUCHER_PURCHASE');assert.equal(row.package_id,null);
    });
    await t.test("order retries and concurrent creation resolve to one order, conflicting keys reject",async()=>{
      const key='synthetic-concurrent-create';const results=await Promise.all([order(group.id,buyer.cookie,key),order(group.id,buyer.cookie,key)]);
      assert.equal(results[0].orderId,results[1].orderId);assert.equal(results.filter(r=>!r.replayed).length,1);
      await assert.rejects(order('999999',buyer.cookie,key),rejected('IDEMPOTENCY_CONFLICT'));
    });
    await t.test("default adapter, false browser proof, pending status, wrong amount/currency issue nothing",async()=>{
      const purchase=await order();
      await assert.rejects(closed.confirmPayment({verified:true,orderId:purchase.orderId}),rejected('UNAVAILABLE'));
      await assert.rejects(service.confirmPayment({verified:true}),rejected('PAYMENT_REJECTED'));
      for(const overrides of [{amountIdr:'1'},{currency:'USD'},{status:'PENDING'}]){
        await assert.rejects(service.confirmPayment(proof(purchase.orderId,overrides as Partial<VerifiedCompanyPayment>)),rejected('PAYMENT_REJECTED'));
      }
      assert.equal(await count('payments'),'0');assert.equal(await count('vouchers'),'0');
    });
    let settledOrder:string;let notification:string;
    await t.test("verified settlement issues exact VC quantity and one active owner atomically",async()=>{
      const purchase=await order();settledOrder=purchase.orderId;notification=proof(settledOrder);
      const done=await service.confirmPayment(notification);assert.equal(done.status,'paid');assert.equal(done.replayed,false);
      assert.equal(await count('payments'),'1');assert.equal(await count('vouchers'),'3');assert.equal(await count('voucher_ownerships'),'3');
      const wallet=await service.wallet(buyer.cookie);assert.equal(wallet.available,'3');assert.equal(wallet.vouchers.length,3);
      for(const item of wallet.vouchers){assert.equal(item.status,'Available');assert.ok(item.code);assert.equal(item.valueGroupRef,base.valueGroupRef);
        const row=(await admin.query("SELECT v.code_hash,i.code_ciphertext FROM vouchers v JOIN voucher_purchase_issuances i ON i.voucher_id=v.id WHERE v.id=$1",[item.voucherId])).rows[0];
        assert.deepEqual(row.code_hash,sha256(item.code!));assert.equal(row.code_ciphertext.includes(Buffer.from(item.code!)),false);
      }
      assert.equal(await count('commission_allocations'),'0');assert.equal(await count('registrations'),'0');
    });
    await t.test("duplicate/concurrent notifications and distinct events for one transaction never double issue",async()=>{
      const replay=await Promise.all([service.confirmPayment(notification),service.confirmPayment(notification)]);assert.ok(replay.every(r=>r.replayed));
      const original=notifications.get(notification)!;
      const another=proof(settledOrder,{transactionRef:original.transactionRef});
      assert.equal((await service.confirmPayment(another)).replayed,true);
      assert.equal(await count('vouchers'),'3');assert.equal(await count('payments'),'1');assert.equal(await count('payment_events'),'2');
      const pending=await order();const first=proof(pending.orderId);const a=notifications.get(first)!;
      const second=proof(pending.orderId,{transactionRef:a.transactionRef});
      const result=await Promise.all([service.confirmPayment(first),service.confirmPayment(second)]);
      assert.equal(result.filter(r=>!r.replayed).length,1);assert.equal(await count('vouchers'),'6');
    });
    await t.test("event/transaction reuse across orders and competing different payments are rejected",async()=>{
      const pending=await order();const original=notifications.get(notification)!;
      await assert.rejects(service.confirmPayment(proof(pending.orderId,{transactionRef:original.transactionRef})),rejected('IDEMPOTENCY_CONFLICT'));
      await assert.rejects(service.confirmPayment(proof(pending.orderId,{eventRef:original.eventRef})),rejected('IDEMPOTENCY_CONFLICT'));
      const race=await Promise.allSettled([service.confirmPayment(proof(pending.orderId)),service.confirmPayment(proof(pending.orderId))]);
      assert.equal(race.filter(r=>r.status==='fulfilled').length,1);assert.equal(await count('vouchers'),'9');
    });
    await t.test("issuance failure rolls back payment, event, ownership and every partial voucher; retry succeeds",async()=>{
      const bulk=await service.configureGroup(sa.cookie,{...base,code:'ROLLBACK-BULK',voucherQuantity:129});
      const pending=await order(bulk.id);const token=proof(pending.orderId);
      const names=['vouchers','payments','payment_events','voucher_ownerships','voucher_ownership_history'];
      const snapshot=async()=>{const values:string[]=[];for(const name of names)values.push(await count(name));return values;};
      const before=await snapshot();
      await admin.query(`CREATE FUNCTION fail_test_issuance() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN
        IF NEW.ordinal=129 THEN RAISE EXCEPTION 'synthetic rollback test'; END IF; RETURN NEW; END$$;
        CREATE TRIGGER fail_test_issuance BEFORE INSERT ON voucher_purchase_issuances FOR EACH ROW EXECUTE FUNCTION fail_test_issuance()`);
      await assert.rejects(service.confirmPayment(token));assert.deepEqual(await snapshot(),before);
      assert.equal((await admin.query("SELECT status FROM orders WHERE id=$1",[pending.orderId])).rows[0].status,'payment_pending');
      await admin.query('DROP TRIGGER fail_test_issuance ON voucher_purchase_issuances; DROP FUNCTION fail_test_issuance()');
      assert.equal((await service.confirmPayment(token)).replayed,false);
      assert.equal(BigInt(await count('vouchers'))-BigInt(before[0]),BigInt(129));
    });
    await t.test("new configuration does not rewrite orders or grant automatic quantity rebates",async()=>{
      const old=await order();const newer=await service.configureGroup(sa.cookie,{...base,grossTotalIdr:'400000',rebateIdr:'0',voucherQuantity:4});
      await assert.rejects(order(),rejected('GROUP_UNAVAILABLE'));
      assert.equal((await order(newer.id)).amountIdr,'400000');
      assert.equal((await service.confirmPayment(proof(old.orderId))).amountIdr,'290000');
      const disabled=await service.configureGroup(sa.cookie,{...base,enabled:false});
      await assert.rejects(order(disabled.id),rejected('GROUP_UNAVAILABLE'));
      await assert.rejects(admin.query('UPDATE voucher_purchase_groups SET rebate_idr=0 WHERE id=$1',[group.id]));
    });
    await t.test("wallet follows transfer: old owner loses code, new owner retains hash and verified source",async()=>{
      const before=await service.wallet(buyer.cookie);const item=before.vouchers[0];const recipient=accounts.Stokis;
      await transferVouchers(db,{senderMemberId:buyer.id,recipientMemberId:recipient.id,voucherIds:[item.voucherId],idempotencyKey:'synthetic-wallet-transfer'});
      assert.equal((await service.wallet(buyer.cookie)).vouchers.some(v=>v.voucherId===item.voucherId),false);
      const incoming=(await service.wallet(recipient.cookie)).vouchers.find(v=>v.voucherId===item.voucherId)!;
      assert.equal(incoming.code,item.code);assert.equal(incoming.status,'Available');
      await assert.rejects(service.wallet(null));
      await auth.logout(recipient.cookie);await assert.rejects(service.wallet(recipient.cookie));
    });
    await t.test("issued VC remains redeemable once by existing registration/shipping core; RO stays separate",async()=>{
      const item=(await service.wallet(buyer.cookie)).vouchers[0];
      const sponsor=(await admin.query('SELECT member_code FROM members WHERE id=$1',[buyer.id])).rows[0].member_code;
      await admin.query("INSERT INTO packages(kind,code,name,is_active) VALUES('REGISTRATION','VC-REG-TEST','Synthetic',true),('RO','VC-RO-TEST','Synthetic',true)");
      const consent=await recordConsent(db,{verifiedSubjectRef:'synthetic-vc-candidate',consentVersion:'synthetic-v1',accepted:true});
      const input={sponsorCode:sponsor,packageCode:'VC-REG-TEST',voucherCode:item.code!,idempotencyKey:'synthetic-vc-register',
        verifiedSubjectRef:'synthetic-vc-candidate',consentRecordId:consent.consentRecordId,requiredConsentVersion:'synthetic-v1',
        voucherAuthorization:testVoucherAuthorization(buyer.id),recipient:testRecipient};
      const registered=await registerVerifiedForTest(db,input);assert.equal((await registerVerifiedForTest(db,input)).registrationId,registered.registrationId);
      const row=(await admin.query(`SELECT r.order_id,o.kind,s.order_id AS shipment_order FROM registrations r JOIN orders o ON o.id=r.order_id
        JOIN order_shipments s ON s.order_id=o.id WHERE r.id=$1`,[registered.registrationId])).rows[0];
      assert.equal(row.kind,'REGISTRATION');assert.equal(row.shipment_order,row.order_id);assert.notEqual(row.order_id,settledOrder);
      assert.equal((await admin.query('SELECT count(*) AS n FROM voucher_redemptions WHERE voucher_id=$1',[item.voucherId])).rows[0].n,'1');
      const redeemed=(await service.wallet(buyer.cookie)).vouchers.find(v=>v.voucherId===item.voucherId)!;
      assert.equal(redeemed.status,'Redeemed');assert.equal(redeemed.code,null);
      await assert.rejects(transferVouchers(db,{senderMemberId:buyer.id,recipientMemberId:accounts.Stokis.id,voucherIds:[item.voucherId],idempotencyKey:'synthetic-redeemed-transfer'}));
      await admin.query("INSERT INTO orders(member_id,package_id,kind,status) SELECT $1,id,'RO','created' FROM packages WHERE code='VC-RO-TEST'",[buyer.id]);
      assert.equal(await count('commission_allocations'),'0');
    });
    await t.test("DB rejects unpaid activation, owner reassignment and history mutation; populated rollback refuses",async()=>{
      const created=await service.configureGroup(sa.cookie,{...base,code:'DB-INTEGRITY'});const pending=await order(created.id);
      await assert.rejects(admin.query("UPDATE orders SET status='paid' WHERE id=$1",[pending.orderId]));
      await assert.rejects(admin.query('DELETE FROM payments'));
      await assert.rejects(admin.query('UPDATE order_items SET quantity=99 WHERE order_id=$1',[pending.orderId]));
      await assert.rejects(admin.query("INSERT INTO voucher_ownerships(voucher_id,owner_member_id,verification_ref) SELECT voucher_id,$1,'forged' FROM voucher_purchase_issuances LIMIT 1",[buyer.id]));
      const legacy=(await admin.query("INSERT INTO vouchers(code_hash) VALUES($1) RETURNING id",[sha256('synthetic-unpaid-unowned')])).rows[0].id;
      assert.equal((await admin.query('SELECT count(*) AS n FROM voucher_ownerships WHERE voucher_id=$1',[legacy])).rows[0].n,'0');
      await assert.rejects(admin.query(down));await admin.query('ROLLBACK');
    });
  }finally{
    if(pool)await pool.end();
    if(schema){await admin.query('ROLLBACK');await admin.query('SET search_path TO public');await admin.query(`DROP SCHEMA ${schema} CASCADE`);}
    await admin.end();
  }
});
