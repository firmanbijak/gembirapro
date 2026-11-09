import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import pg from 'pg';
import { createLoginService, provisionLoginCredential } from '../lib/auth/service.ts';
import { SESSION_COOKIE } from '../lib/auth/primitives.ts';
import { createVerificationService } from '../lib/verification/service.ts';
import { testPolicy } from './helpers/verification.ts';
import { createVoucherPurchaseService } from '../lib/vouchers/purchases.ts';
import { createPinRepeatOrder } from '../lib/vouchers/pin-repeat-order.ts';
import { transferVouchers } from '../lib/vouchers/transfers.ts';
import { createSuperadminOperations } from '../lib/superadmin/service.ts';
import { createRegistrationConfiguration } from '../lib/registration/configuration.ts';

const url=process.env.HEPIPRO_TEST_DB_URL;
test('paid PIN Repeat Order: isolated PostgreSQL transaction and anti-duplication',{
  skip:!url,timeout:180_000,
},async t=>{
  const admin=new pg.Client({connectionString:url});await admin.connect();
  let schema:string|undefined,pool:pg.Pool|undefined;
  try{
    assert.equal((await admin.query('SELECT current_database() AS db')).rows[0].db,'hepipro_p02a_test');
    schema=`pin_ro_${process.pid}_${randomBytes(4).toString('hex')}`;
    await admin.query(`CREATE SCHEMA ${schema}`);await admin.query(`SET search_path TO ${schema}`);
    const dir=path.resolve(import.meta.dirname,'../../../db/migrations');
    for(const file of (await readdir(dir)).filter(f=>f.endsWith('.up.sql')).sort())
      await admin.query(await readFile(path.join(dir,file),'utf8'));
    await t.test('empty 0031 rollback and reapply',async()=>{
      await admin.query(await readFile(path.join(dir,'0031_pin_types_repeat_order.down.sql'),'utf8'));
      assert.equal((await admin.query("SELECT to_regclass('pin_types') AS t")).rows[0].t,null);
      await admin.query(await readFile(path.join(dir,'0031_pin_types_repeat_order.up.sql'),'utf8'));
    });
    pool=new pg.Pool({connectionString:url,max:3,options:`-c search_path=${schema}`,statement_timeout:15_000});
    const db=pool,messages:{challengeId:string;code:string}[]=[];
    const otp=createVerificationService({pool:db,purpose:'login_mfa',policy:testPolicy,
      otpSecret:randomBytes(48).toString('hex'),fingerprintSecret:randomBytes(48).toString('hex'),
      email:{async send(m){messages.push(m);}},whatsapp:{async send(){throw new Error('No WA fixture');}},
      adminAuth:{secret:'',issuer:'isolated-pin-ro-test'}});
    const auth=createLoginService({pool:db,otp,issuer:'isolated-pin-ro-test',
      secret:randomBytes(48).toString('hex'),rateSecret:randomBytes(48).toString('hex'),
      policy:{sessionSeconds:3600,pendingSeconds:300,freshMfaSeconds:300,windowSeconds:900,
        accountLimit:100,globalLimit:100,passwordMinLength:15}});
    const accounts:{id:string;cookie:string}[]=[];
    for(let i=0;i<3;i++){
      const row=(await admin.query("INSERT INTO members(status) VALUES('Aktif') RETURNING id")).rows[0];
      const email=`pin-ro-${i}@example.test`,password='synthetic-pin-ro-password';
      await provisionLoginCredential(db,{memberId:row.id,email,password,enabled:true,
        contactVerificationRef:'isolated-fixture'},15);
      if(i===2)await admin.query('INSERT INTO verification_superadmins(member_id,enabled) VALUES($1,true)',[row.id]);
      const logged=await auth.login({email,password},null);let cookie=`${SESSION_COOKIE}=${logged.cookie.value}`;
      if(i===2){const challenge=await auth.sendMfa(cookie);
        cookie=`${SESSION_COOKIE}=${(await auth.verifyMfa(cookie,{...challenge,code:messages.at(-1)!.code,rememberDevice:false})).cookie.value}`;}
      accounts.push({id:row.id,cookie});
    }
    const [owner,other,superadmin]=accounts;
    const value='100000';
    await admin.query(`INSERT INTO pin_types(code,version,name,value_idr,enabled,configured_by)
      VALUES('TEST-PIN',1,'PIN Uji', $1,true,$2)`, [value,superadmin.id]);
    const packageId=(await admin.query(`INSERT INTO packages(kind,code,name,is_active)
      VALUES('RO','TEST-RO','Paket Uji',true) RETURNING id`)).rows[0].id;
    const incompatibleId=(await admin.query(`INSERT INTO packages(kind,code,name,is_active)
      VALUES('RO','OTHER-RO','Paket Lain',true) RETURNING id`)).rows[0].id;
    for(const id of [packageId,incompatibleId])await admin.query(`INSERT INTO package_specs
      (package_id,version,sku_ref,contents,value_idr,product_type,configured_by)
      VALUES($1,1,$2,'Isi uji',$3,'PHYSICAL',$4)`, [id,`SKU-${id}`,value,superadmin.id]);
    await admin.query(`INSERT INTO ro_pin_package_links(pin_type_code,pin_type_version,package_id,enabled,configured_by)
      VALUES('TEST-PIN',1,$1,true,$2)`, [packageId,superadmin.id]);
    const address={street:'Jalan Uji',houseNumber:'7',rt:'001',rw:'002',village:'Desa Uji',
      district:'Kecamatan Uji',regency:'Kota Uji',province:'Provinsi Uji',postalCode:'12345',
      regionCode:null,districtCode:null,regencyCode:null,provinceCode:null};
    await admin.query(`INSERT INTO member_addresses(member_id,recipient_name,recipient_phone,address_details)
      VALUES($1,'Pemilik Uji','080000000000',$2::jsonb)`, [owner.id,JSON.stringify(address)]);
    await admin.query(`INSERT INTO member_addresses(member_id,recipient_name,recipient_phone,address_details)
      VALUES($1,'Penerima Uji','080000000001',$2::jsonb)`, [other.id,JSON.stringify(address)]);
    const purchases=createVoucherPurchaseService({pool:db,auth,codeSecret:randomBytes(48).toString('hex'),
      payments:{async verify(input){if(typeof input!=='string')throw new Error('Isolated fixture only');
        const paymentAmount=(await admin.query(`SELECT g.payable_total_idr FROM voucher_purchase_details d
          JOIN voucher_purchase_groups g ON g.id=d.group_id WHERE d.order_id=$1`,[input])).rows[0]?.payable_total_idr;
        if(!paymentAmount)throw new Error('Unknown isolated order');
        return {orderId:input,provider:'fixture',eventRef:`event-${input}`,
          transactionRef:`transfer-${input}`,amountIdr:paymentAmount,currency:'IDR',status:'PAID'};}}});
    const offer=await purchases.configureGroup(superadmin.cookie,{code:'TEST-OFFER',buyerRole:'Member',
      valueGroupRef:'TEST-PIN',minimumVouchers:1,voucherQuantity:2,grossTotalIdr:value,
      rebateIdr:'0',enabled:true,reason:'Isolated fixture'});
    const bought=await purchases.createOrder(owner.cookie,{groupId:offer.id,idempotencyKey:'test-pin-purchase'});
    assert.equal((await admin.query('SELECT count(*)::int AS n FROM product_sale_events')).rows[0].n,0);
    await purchases.confirmPayment(bought.orderId);
    const wallet=await purchases.wallet(owner.cookie);
    assert.equal(wallet.available,'2');assert.equal(wallet.vouchers[0].pinValueIdr,value);
    const [first,second]=wallet.vouchers;
    const service=createPinRepeatOrder(db,auth);
    await t.test('multiple PIN values coexist and transfer preserves value',async()=>{
      await assert.rejects(admin.query(`INSERT INTO pin_types(code,version,name,value_idr,enabled,configured_by)
        VALUES('FORGED',1,'Unauthorized',1,true,$1)`,[other.id]));
      const operations=createSuperadminOperations({pool:db,auth,purchases,
        configuration:createRegistrationConfiguration(db,auth),verification:otp});
      const highType={action:'pinType',code:'TEST-HIGH',name:'PIN Nilai Lain',valueIdr:'200000',
        enabled:true,reason:'Isolated fixture'};
      await assert.rejects(operations.write(owner.cookie,highType));
      await operations.write(superadmin.cookie,highType);
      assert.equal((await admin.query("SELECT count(*)::int AS n FROM pin_configuration_audit WHERE entity_type='PIN_TYPE' AND entity_ref='TEST-HIGH'")).rows[0].n,1);
      await assert.rejects(admin.query("UPDATE pin_configuration_audit SET reason='Changed' WHERE entity_ref='TEST-HIGH'"));
      await operations.write(superadmin.cookie,{action:'packageSpec',packageId:incompatibleId,
        skuRef:'SKU-HIGH',contents:'Isi uji nilai lain',valueIdr:'200000',productType:'PHYSICAL',reason:'Isolated fixture'});
      await operations.write(superadmin.cookie,{action:'roPinPackage',pinTypeCode:'TEST-HIGH',
        packageId:incompatibleId,enabled:true,reason:'Isolated fixture'});
      const high=await purchases.configureGroup(superadmin.cookie,{code:'TEST-HIGH-OFFER',buyerRole:'Member',
        valueGroupRef:'TEST-HIGH',minimumVouchers:1,voucherQuantity:1,grossTotalIdr:'200000',
        rebateIdr:'0',enabled:true,reason:'Isolated fixture'});
      const highOrder=await purchases.createOrder(owner.cookie,{groupId:high.id,idempotencyKey:'test-high-purchase'});
      await purchases.confirmPayment(highOrder.orderId);
      const mixed=await purchases.wallet(owner.cookie);
      assert.equal(mixed.available,'3');
      const highPin=mixed.vouchers.find(p=>p.pinValueIdr==='200000');assert.ok(highPin);
      await transferVouchers(db,{senderMemberId:owner.id,recipientMemberId:other.id,
        voucherIds:[highPin.voucherId],idempotencyKey:'test-high-pin-transfer'});
      assert.equal((await purchases.wallet(other.cookie)).vouchers[0].pinValueIdr,'200000');
      assert.equal((await purchases.wallet(owner.cookie)).available,'2');
      assert.equal((await admin.query('SELECT count(*)::int AS n FROM product_sale_events')).rows[0].n,0);
      await assert.rejects(service.usePin(owner.cookie,{pinId:highPin.voucherId,packageCode:'OTHER-RO',idempotencyKey:'old-owner-attempt'}));
      const transferred=await service.usePin(other.cookie,{pinId:highPin.voucherId,packageCode:'OTHER-RO',idempotencyKey:'new-owner-order'});
      assert.ok(transferred.orderId);
      assert.equal((await admin.query('SELECT count(*)::int AS n FROM ro_pin_redemptions WHERE voucher_id=$1',[highPin.voucherId])).rows[0].n,1);
    });
    await t.test('owner, compatible package and payment are required',async()=>{
      assert.equal((await service.choices(owner.cookie)).choices.length,2);
      await assert.rejects(service.usePin(other.cookie,{pinId:first.voucherId,packageCode:'TEST-RO',idempotencyKey:'wrong-owner'}));
      await assert.rejects(service.usePin(owner.cookie,{pinId:first.voucherId,packageCode:'OTHER-RO',idempotencyKey:'wrong-package'}));
      assert.equal((await admin.query("SELECT count(*)::int AS n FROM orders WHERE kind='RO' AND member_id=$1",[owner.id])).rows[0].n,0);
    });
    await t.test('same PIN and key replay one RO, one shipment, no invented commission',async()=>{
      const input={pinId:first.voucherId,packageCode:'TEST-RO',idempotencyKey:'same-pin-order'};
      const pair=await Promise.all([service.usePin(owner.cookie,input),service.usePin(owner.cookie,input)]);
      assert.equal(pair[0].orderId,pair[1].orderId);assert.equal(pair.filter(x=>!x.replayed).length,1);
      const orderId=pair[0].orderId;
      const row=(await admin.query(`SELECT o.kind,o.status,s.recipient_name,s.recipient_address_details,
        s.package_name_snapshot,r.payment_id FROM orders o JOIN order_shipments s ON s.order_id=o.id
        JOIN ro_pin_redemptions r ON r.order_id=o.id WHERE o.id=$1`,[orderId])).rows[0];
      assert.equal(row.kind,'RO');assert.equal(row.status,'paid');assert.equal(row.recipient_name,'Pemilik Uji');
      assert.deepEqual(row.recipient_address_details,address);assert.equal(row.package_name_snapshot,'Paket Uji');
      assert.ok(row.payment_id);
      assert.equal((await admin.query('SELECT count(*)::int AS n FROM commission_allocations')).rows[0].n,0);
      assert.equal((await admin.query('SELECT state FROM commission_runs WHERE order_id=$1',[orderId])).rows[0].state,'NO_ACTIVE_PLAN');
      await assert.rejects(service.usePin(owner.cookie,{...input,idempotencyKey:'different-key'}));
      await assert.rejects(admin.query('INSERT INTO voucher_redemptions(voucher_id,registration_id,redeemed_by_member_id) VALUES($1,1,$2)',[first.voucherId,owner.id]));
      await assert.rejects(admin.query('UPDATE voucher_ownerships SET owner_member_id=$2 WHERE voucher_id=$1',[first.voucherId,other.id]));
      await admin.query("UPDATE member_addresses SET recipient_name='Nama Baru' WHERE member_id=$1",[owner.id]);
      assert.equal((await admin.query('SELECT recipient_name FROM order_shipments WHERE order_id=$1',[orderId])).rows[0].recipient_name,'Pemilik Uji');
      assert.equal((await purchases.wallet(owner.cookie)).vouchers[0].status,'Redeemed');
    });
    await t.test('parallel different keys cannot redeem one PIN twice',async()=>{
      const results=await Promise.allSettled([
        service.usePin(owner.cookie,{pinId:second.voucherId,packageCode:'TEST-RO',idempotencyKey:'second-a'}),
        service.usePin(owner.cookie,{pinId:second.voucherId,packageCode:'TEST-RO',idempotencyKey:'second-b'})]);
      assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
      assert.equal((await admin.query('SELECT count(*)::int AS n FROM ro_pin_redemptions WHERE voucher_id=$1',[second.voucherId])).rows[0].n,1);
    });
    await t.test('Suspended owner cannot redeem; existing records remain intact',async()=>{
      await admin.query("UPDATE members SET status='Suspend' WHERE id=$1",[owner.id]);
      await assert.rejects(service.choices(owner.cookie));
      assert.equal((await admin.query('SELECT count(*)::int AS n FROM ro_pin_redemptions')).rows[0].n,3);
    });
    await t.test('rollback refuses real configuration and RO history',async()=>{
      await assert.rejects(admin.query(await readFile(path.join(dir,'0031_pin_types_repeat_order.down.sql'),'utf8')));
      await admin.query('ROLLBACK');
      assert.equal((await admin.query('SELECT count(*)::int AS n FROM ro_pin_redemptions')).rows[0].n,3);
    });
  }finally{await pool?.end();if(schema)await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);await admin.end();}
});
