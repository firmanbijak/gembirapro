import { createProductSales } from '../lib/commissions/sales.ts';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import pg from 'pg';
import { createCommissionEngine, type RecognizedProductSale } from '../lib/commissions/engine.ts';
import { createPlanRegistry } from '../lib/commissions/plans.ts';
import { readCommissionHistory } from '../lib/commissions/management.ts';
import { createLoginService, provisionLoginCredential } from '../lib/auth/service.ts';
import { SESSION_COOKIE } from '../lib/auth/primitives.ts';
import { createVerificationService } from '../lib/verification/service.ts';
import { testPolicy, verificationFixture, registerVerifiedForTest } from './helpers/verification.ts';
import { testRecipient } from './helpers/shipping-recipient.ts';
import { testVoucherAuthorization } from './helpers/member-authorization.ts';
import { recordConsent } from '../lib/registration/consent.ts';
import { createVoucherPurchaseService } from '../lib/vouchers/purchases.ts';
import { createMemberDashboard } from '../lib/dashboard/service.ts';
import { createSuperadminOperations } from '../lib/superadmin/service.ts';
import { createRegistrationConfiguration } from '../lib/registration/configuration.ts';
import { handleSuperadmin } from '../lib/superadmin/http.ts';
const url = process.env.HEPIPRO_TEST_DB_URL;
test('Commission engine: approved synthetic product events in disposable schema ONLY', { skip: !url, timeout: 180000 }, async t => {
  const admin = new pg.Client({ connectionString: url }); await admin.connect(); let schema: string | undefined, pool: pg.Pool | undefined;
  try {
    assert.equal((await admin.query('SELECT current_database() AS db')).rows[0].db, 'hepipro_p02a_test');
    schema = `commissions_${process.pid}_${randomBytes(4).toString('hex')}`;
    await admin.query(`CREATE SCHEMA ${schema}`); await admin.query(`SET search_path TO ${schema}`);
    const dir = path.resolve(import.meta.dirname, '../../../db/migrations');
    for (const file of (await readdir(dir)).filter(f => f.endsWith('.up.sql')).sort()) await admin.query(await readFile(path.join(dir, file), 'utf8'));
    await t.test('empty rollback and reapply preserve all previous modules', async () => {
      await admin.query(await readFile(path.join(dir, '0032_direct_commission_activation.down.sql'), 'utf8'));
      await admin.query(await readFile(path.join(dir, '0019_commission_plan_dashboard.down.sql'), 'utf8'));
      await admin.query(await readFile(path.join(dir, '0018_eligible_product_sales.down.sql'), 'utf8'));
      await admin.query(await readFile(path.join(dir, '0017_commission_engine.down.sql'), 'utf8'));
      assert.ok((await admin.query("SELECT to_regclass('voucher_purchase_issuances') AS n")).rows[0].n);
      await admin.query(await readFile(path.join(dir, '0017_commission_engine.up.sql'), 'utf8'));
      await admin.query(await readFile(path.join(dir, '0018_eligible_product_sales.up.sql'), 'utf8'));
      await admin.query(await readFile(path.join(dir, '0019_commission_plan_dashboard.up.sql'), 'utf8'));
      await admin.query(await readFile(path.join(dir, '0032_direct_commission_activation.up.sql'), 'utf8'));
    });
    pool = new pg.Pool({ connectionString: url, max: 2, options: `-c search_path=${schema}`, statement_timeout: 15000 }); const db = pool;
    const messages: { challengeId: string; code: string }[] = [];
    const otp = createVerificationService({ pool: db, purpose: 'login_mfa', policy: testPolicy, otpSecret: randomBytes(48).toString('hex'), fingerprintSecret: randomBytes(48).toString('hex'),
      email: { async send(m) { messages.push(m); } }, whatsapp: { async send() { throw new Error('Unavailable test channel'); } }, adminAuth: { secret: '', issuer: 'isolated-test' } });
    const auth = createLoginService({ pool: db, otp, issuer: 'isolated-commission-test', secret: randomBytes(48).toString('hex'), rateSecret: randomBytes(48).toString('hex'),
      policy: { sessionSeconds: 3600, pendingSeconds: 300, freshMfaSeconds: 300, windowSeconds: 900, accountLimit: 100, globalLimit: 100, passwordMinLength: 15 } });
    let ancestor: string | null = null;
    for (let i = 0; i < 11; i++) ancestor = (await admin.query("INSERT INTO members(status,sponsor_id) VALUES('Aktif',$1) RETURNING id", [ancestor])).rows[0].id;
    const accounts: { id: string; code: string; cookie: string }[] = [];
    for (let i = 0; i < 2; i++) {
      const m = (await admin.query("INSERT INTO members(status,sponsor_id) VALUES('Aktif',$1) RETURNING id,member_code", [i === 0 ? ancestor : null])).rows[0];
      const email = `commissions-${i}@example.test`, password = 'synthetic-commission-password';
      await provisionLoginCredential(db, { memberId: m.id, email, password, enabled: true, contactVerificationRef: 'synthetic-test-contact' }, 15);
      if (i === 1) await admin.query('INSERT INTO verification_superadmins(member_id,enabled) VALUES($1,true)', [m.id]);
      const login = await auth.login({ email, password }, null); let cookie = `${SESSION_COOKIE}=${login.cookie.value}`;
      if (i === 1) { const sent = await auth.sendMfa(cookie); const code = messages.find(m => m.challengeId === sent.challengeId)!.code; cookie = `${SESSION_COOKIE}=${(await auth.verifyMfa(cookie, { ...sent, code, rememberDevice: false })).cookie.value}`; }
      accounts.push({ id: m.id, code: m.member_code, cookie });
    }
    const [owner, sa] = accounts;
    await admin.query(`INSERT INTO pin_types(code,version,name,value_idr,enabled,configured_by)
      VALUES('synthetic-group',1,'Synthetic test PIN',100000,true,$1)`,[sa.id]);
    const purchases = createVoucherPurchaseService({ pool: db, auth, codeSecret: randomBytes(48).toString('hex'), payments: { async verify(input) {
      if (typeof input !== 'string') throw new Error('Synthetic fixture receipt required');
      return { orderId: input, provider: 'isolated-fixture', eventRef: `fixture-${input}`, transactionRef: `fixture-${input}`, amountIdr: '100000', currency: 'IDR', status: 'PAID' };
    } } });
    const group = await purchases.configureGroup(sa.cookie, { code: 'FIXTURE', buyerRole: 'Member', valueGroupRef: 'synthetic-group', minimumVouchers: 1, voucherQuantity: 100, grossTotalIdr: '100000', rebateIdr: '0', enabled: true, reason: 'Synthetic isolated fixture, never production rates' });
    const vcOrder = await purchases.createOrder(owner.cookie, { groupId: group.id, idempotencyKey: 'commission-test-vouchers' }); await purchases.confirmPayment(vcOrder.orderId);
    const vouchers = (await purchases.wallet(owner.cookie, { limit: 100 })).vouchers;
    const registrationPackage = (await admin.query("INSERT INTO packages(kind,code,name,is_active) VALUES('REGISTRATION','COM-REG','Synthetic product',true) RETURNING id")).rows[0].id as string;
    const roPackage = (await admin.query("INSERT INTO packages(kind,code,name,is_active) VALUES('RO','COM-RO','Synthetic RO product',true) RETURNING id")).rows[0].id as string;
    const verification = verificationFixture(db);
    const ops = createSuperadminOperations({ pool: db, auth, purchases, configuration: createRegistrationConfiguration(db, auth), verification: verification.service });
    const runtime = () => ({ service: ops, origin: 'https://hepipro.test' });
    const call = (input: unknown, cookie = sa.cookie, origin = 'https://hepipro.test') => handleSuperadmin(new Request('https://hepipro.test/v1/superadmin-operations', { method: 'POST', headers: { cookie, origin, 'Content-Type': 'application/json' }, body: JSON.stringify(input) }), runtime);
    const regRates = { hsFirst5: '800000', hs6plus: '1000000', hg: Array(10).fill('25000'), hsu: '200000' };
    const configInput = { action: 'commissionConfig', packageId: registrationPackage, expectedVersion: null, rates: regRates, reason: 'Synthetic PRD example for isolated tests only' };
    await t.test('configuration requires real Superadmin + MFA, CSRF, audited versions and strict input', async () => {
      assert.equal((await call(configInput, owner.cookie)).status, 403); assert.equal((await call(configInput, `${SESSION_COOKIE}=forged`)).status, 401);
      assert.equal((await call(configInput, sa.cookie, 'https://attacker.test')).status, 403);
      assert.equal((await call({ ...configInput, rates: { ...regRates, hg: Array(11).fill('1') } })).status, 400);
      assert.equal((await call({ ...configInput, rates: { ...regRates, hsFirst5: 800000 } })).status, 400);
      assert.equal((await call(configInput)).status, 200); assert.equal((await call(configInput)).status, 400);
      assert.equal((await call({ action: 'commissionConfig', packageId: roPackage, expectedVersion: null, rates: { hsRo: '0', hg: Array(10).fill('0'), hsu: '0' }, reason: 'Explicit zero RO fixture' })).status, 200);
      await assert.rejects(admin.query('UPDATE registration_commission_configs SET hs_first5_idr=1'));
      await assert.rejects(admin.query('DELETE FROM commission_config_audit'));
    });
    await createRegistrationConfiguration(db,auth).write(sa.cookie,{kind:'mapping',packageId:registrationPackage,groupId:group.id,enabled:true,reason:'Synthetic package/group approval'});
    const registry=createPlanRegistry(auth);
    async function publish(packageId:string,expectedVersion:number|null){
      const table=packageId===registrationPackage?'registration_commission_configs':'ro_commission_configs';
      const config=(await admin.query(`SELECT id FROM ${table} WHERE package_id=$1 ORDER BY version DESC LIMIT 1`,[packageId])).rows[0].id;
      return registry.recordApproved(sa.cookie,{packageId,configId:config,expectedVersion,ruleVersion:'PRD-v0.4-Q5',skuRef:packageId===registrationPackage?'synthetic-approved-sku':'synthetic-approved-ro',productType:'PHYSICAL',documentRef:'synthetic-test-only-document',documentSha256:'a'.repeat(64),businessApprovalRef:'synthetic-business-approval',financeApprovalRef:'synthetic-finance-approval',skuApprovalRef:'synthetic-SKU-approval',enabled:true,officiallyApproved:true,reason:'Synthetic approval fixture ONLY'});
    }
    await publish(registrationPackage,null);await publish(roPackage,null);
    const sales = new Map<string, RecognizedProductSale>();
    const engine = createCommissionEngine(db, { async verify(_db, id) { return sales.get(id) ?? null; } });
    const ordinals = new Map<string, number>(); let n = 0;
    type Sale = { memberId: string; memberCode: string; orderId: string; registrationId: string };
    async function registration(sponsor: { id: string; code: string }): Promise<Sale> {
      const voucher = vouchers[n++], subject = `commission-fixture-${n}`;
      assert.ok(voucher?.code);
      const consent = await recordConsent(db, { verifiedSubjectRef: subject, consentVersion: 'test-only', accepted: true });
      const registered = await registerVerifiedForTest(db, { sponsorCode: sponsor.code, packageCode: 'COM-REG', voucherCode: voucher.code, verifiedSubjectRef: subject, consentRecordId: consent.consentRecordId, requiredConsentVersion: 'test-only', voucherAuthorization: testVoucherAuthorization(owner.id), recipient: testRecipient, idempotencyKey: subject });
      const row = (await admin.query('SELECT member_id,order_id FROM registrations WHERE id=$1', [registered.registrationId])).rows[0];
      // The approved SKU recognition adapter is a TEST fixture, not an automatic registration trigger.
      const item = (await admin.query("INSERT INTO order_items(order_id,sku_ref,quantity,line_total_idr,product_type_snapshot) VALUES($1,'synthetic-approved-sku',1,100000,'PHYSICAL') RETURNING id", [row.order_id])).rows[0];
      await admin.query('INSERT INTO product_sale_events(order_id) VALUES($1)',[row.order_id]);
      const ordinal = (ordinals.get(sponsor.id) ?? 0) + 1; ordinals.set(sponsor.id, ordinal);
      sales.set(row.order_id, { planReleaseId:(await admin.query('SELECT id FROM commission_plan_releases WHERE package_id=$1 ORDER BY version DESC LIMIT 1',[registrationPackage])).rows[0].id, approvedConfigId: (await admin.query('SELECT id FROM registration_commission_configs WHERE package_id=$1 ORDER BY version DESC LIMIT 1',[registrationPackage])).rows[0].id, sourceRef: `synthetic-sale-${n}`, policyRef: 'synthetic-approved-plan-and-sku', evidenceRef: 'synthetic-product-sale-receipt', recognizedAt: (await admin.query('SELECT recognized_at::text AS at FROM product_sale_events WHERE order_id=$1',[row.order_id])).rows[0].at, orderItemId: item.id, eligibility: { hs: true, hg: Array(10).fill(true), hsu: true }, closingOrdinal: String(ordinal) });
      return { memberId: row.member_id, memberCode: (await admin.query('SELECT member_code FROM members WHERE id=$1', [row.member_id])).rows[0].member_code, orderId: row.order_id, registrationId: registered.registrationId };
    }
    const sponsor = (sale: Sale) => ({ id: sale.memberId, code: sale.memberCode });
    const total = (rows: { amountIdr: string }[]) => rows.reduce((sum, a) => sum + BigInt(a.amountIdr), BigInt(0)).toString();
    const roots: Sale[] = [];
    await t.test('no source, VC purchase, pending/unrecognized product and wrong item cannot create commissions', async () => {
      await assert.rejects(createCommissionEngine(db).process(vcOrder.orderId), { code: 'SOURCE_UNAVAILABLE' });
      await assert.rejects(engine.process(vcOrder.orderId), { code: 'INELIGIBLE_SOURCE' });
      const sale = await registration(owner); roots.push(sale); const event = sales.get(sale.orderId)!; sales.delete(sale.orderId);
      await assert.rejects(engine.process(sale.orderId), { code: 'INELIGIBLE_SOURCE' });
      sales.set(sale.orderId, { ...event, orderItemId: '9223372036854775807' }); await assert.rejects(engine.process(sale.orderId), { code: 'INELIGIBLE_SOURCE' });
      sales.set(sale.orderId,{...event,approvedConfigId:'9223372036854775807'}); await assert.rejects(engine.process(sale.orderId),{code:'CONFIG_UNDECIDED'});
      sales.set(sale.orderId, event); assert.equal((await engine.process(sale.orderId)).allocations[0].amountIdr, '800000');
      // Adversarial legacy fixture: a confirmed_at flag is NOT a verified company receipt.
      await admin.query('BEGIN');
      const legacy=(await admin.query('INSERT INTO vouchers(code_hash,payment_confirmed_at) VALUES($1,clock_timestamp()) RETURNING id',[randomBytes(32)])).rows[0].id;
      await admin.query("INSERT INTO voucher_ownerships(voucher_id,owner_member_id,verification_ref) VALUES($1,$2,'synthetic-legacy-unproven')",[legacy,owner.id]);
      const candidate=(await admin.query("INSERT INTO members(status,sponsor_id) VALUES('Aktif',$1) RETURNING id",[owner.id])).rows[0].id;
      const legacyOrder=(await admin.query("INSERT INTO orders(member_id,package_id,kind,status) VALUES($1,$2,'REGISTRATION','created') RETURNING id",[candidate,registrationPackage])).rows[0].id;
      const reg=(await admin.query('INSERT INTO registrations(member_id,order_id,voucher_id) VALUES($1,$2,$3) RETURNING id',[candidate,legacyOrder,legacy])).rows[0].id;
      await admin.query('INSERT INTO voucher_redemptions(voucher_id,registration_id,redeemed_by_member_id,owner_member_id) VALUES($1,$2,$3,$4)',[legacy,reg,candidate,owner.id]);
      await admin.query('SELECT * FROM ensure_registration_shipment($1,$2,$3,$4,$5,$6)',[legacyOrder,legacy,testRecipient.name,testRecipient.phone,testRecipient.address,`member:${owner.id}`]);
      await admin.query('COMMIT');
      const legacyItem=(await admin.query("INSERT INTO order_items(order_id,sku_ref,quantity,line_total_idr) VALUES($1,'unproven-legacy-fixture',1,100000) RETURNING id",[legacyOrder])).rows[0].id;
      sales.set(legacyOrder,{...event,sourceRef:'synthetic-legacy-invalid',orderItemId:legacyItem,recognizedAt:(await admin.query('SELECT clock_timestamp()::text AS at')).rows[0].at,closingOrdinal:'2'});
      await assert.rejects(engine.process(legacyOrder),{code:'INELIGIBLE_SOURCE'});
      assert.equal((await admin.query('SELECT count(*) FROM commission_runs WHERE order_id=$1',[legacyOrder])).rows[0].count,'0');

    });
    await t.test('closing fifth qualifies; sixth creates root without HSU; retry/concurrency never double allocates', async () => {
      for (let i = 1; i < 6; i++) {
        const sale = await registration(owner); roots.push(sale);
        const results = await Promise.all([engine.process(sale.orderId), engine.process(sale.orderId)]);
        assert.equal(results.filter(r => r.replayed).length, 1);
        assert.equal(results[0].allocations.filter(a => a.kind === 'HG').length, 10);
        assert.equal(results[0].allocations[0].amountIdr, i < 5 ? '800000' : '1000000');
        assert.equal(results[0].allocations.some(a => a.kind === 'HSU'), false);
        if(i===3||i===4){const progress=await auth.withSession(owner.cookie,(client,actor)=>readCommissionHistory(client,actor.memberId));assert.equal(progress.validClosings,String(i+1));assert.equal(progress.qualified,i===4);}
      }
      assert.equal((await admin.query('SELECT valid_closings FROM member_closing_totals WHERE member_id=$1', [owner.id])).rows[0].valid_closings, '6');
      assert.equal((await admin.query('SELECT count(*) FROM hsu_matrix_positions WHERE owner_member_id=$1', [owner.id])).rows[0].count, '1');
      assert.equal((await admin.query('SELECT sum(amount_idr)::text AS amount FROM commission_allocations WHERE beneficiary_member_id=$1 AND commission_kind=\'HS\'', [owner.id])).rows[0].amount, '5000000');
    });
    let firstChild!: Sale, split!: Sale;
    await t.test('Matrix 5 children, branch sixth exits old matrix; new owner Qualified and unlimited depth', async () => {
      for (let i = 0; i < 6; i++) {
        const sale = await registration(sponsor(roots[5])); if (i === 0) firstChild = sale; if (i === 5) split = sale;
        const { allocations } = await engine.process(sale.orderId);
        assert.equal(allocations.filter(a => a.kind === 'HSU').length, i < 5 ? 1 : 0);
        if (i < 5) { assert.equal(allocations.at(-1)?.beneficiaryId, owner.id); assert.equal(total(allocations), '1250000'); }
      }
      const splitChild = await registration(sponsor(split)); const result = await engine.process(splitChild.orderId);
      assert.equal(result.allocations.at(-1)?.beneficiaryId, roots[5].memberId);
      let parent = firstChild;
      for (let depth = 2; depth <= 12; depth++) {
        const child = await registration(sponsor(parent)); const result = await engine.process(child.orderId);
        assert.equal(result.allocations.at(-1)?.beneficiaryId, owner.id); parent = child;
      }
      const depth = (await admin.query('SELECT depth FROM hsu_matrix_positions WHERE member_id=$1', [parent.memberId])).rows[0].depth;
      assert.equal(depth, 12); assert.equal((await admin.query('SELECT count(*) FROM hsu_matrix_positions WHERE parent_position_id=(SELECT id FROM hsu_matrix_positions WHERE member_id=$1)', [roots[5].memberId])).rows[0].count, '5');
    });
    await t.test('out of order source ordinal is deferred; no counter or partial history remains', async () => {
      const first = await registration(owner), second = await registration(owner);
      const reference=sales.get(first.orderId)!.sourceRef;
      sales.get(first.orderId)!.sourceRef=sales.get(roots[0].orderId)!.sourceRef;
      await assert.rejects(engine.process(first.orderId),{code:'23505'});
      assert.equal((await admin.query('SELECT count(*) FROM commission_runs WHERE order_id=$1',[first.orderId])).rows[0].count,'0');
      sales.get(first.orderId)!.sourceRef=reference;

      await assert.rejects(engine.process(second.orderId), { code: 'ORDERING_REQUIRED' });
      assert.equal((await admin.query('SELECT count(*) FROM commission_runs WHERE order_id=$1', [second.orderId])).rows[0].count, '0');
      const pair = await Promise.allSettled([engine.process(first.orderId),engine.process(second.orderId)]);
      assert.equal(pair[0].status,'fulfilled');
      if(pair[1].status==='rejected') { assert.equal(pair[1].reason.code,'ORDERING_REQUIRED'); await engine.process(second.orderId); }
      assert.equal((await admin.query('SELECT count(*) FROM commission_closings WHERE order_id=ANY($1::bigint[])',[[first.orderId,second.orderId]])).rows[0].count,'2');
    });
    await t.test('config changes preserve original rates by recognition time and replay returns immutable history', async () => {
      const sale = await registration(owner);
      assert.equal((await call({ ...configInput, expectedVersion: 1, rates: { ...regRates, hs6plus: '1100000' } })).status, 200);
      const original = await engine.process(sale.orderId); assert.equal(original.allocations[0].amountIdr, '1000000');
      await publish(registrationPackage,1);
      const next = await registration(owner); assert.equal((await engine.process(next.orderId)).allocations[0].amountIdr, '1100000');
      assert.deepEqual((await engine.process(sale.orderId)).allocations, original.allocations);
    });
    async function ro(memberId: string) {
      const o = (await admin.query("INSERT INTO orders(member_id,package_id,kind,status) VALUES($1,$2,'RO','created') RETURNING id", [memberId, roPackage])).rows[0];
      const item = (await admin.query("INSERT INTO order_items(order_id,sku_ref,quantity,line_total_idr,product_type_snapshot) VALUES($1,'synthetic-approved-ro',1,100000,'PHYSICAL') RETURNING id", [o.id])).rows[0];
      await admin.query("INSERT INTO ro_payment_receipts(order_id,provider,transaction_ref,event_ref,amount_idr,currency) VALUES($1,'synthetic-engine-test',$2,$2,100000,'IDR')",[o.id,`synthetic-${o.id}`]);await admin.query("UPDATE orders SET status='paid' WHERE id=$1",[o.id]);await admin.query('INSERT INTO product_sale_events(order_id) VALUES($1)',[o.id]);
      sales.set(o.id, { planReleaseId:(await admin.query('SELECT id FROM commission_plan_releases WHERE package_id=$1 ORDER BY version DESC LIMIT 1',[roPackage])).rows[0].id, approvedConfigId: (await admin.query('SELECT id FROM ro_commission_configs WHERE package_id=$1 ORDER BY version DESC LIMIT 1',[roPackage])).rows[0].id, sourceRef: `synthetic-ro-${o.id}`, policyRef: 'synthetic-approved-RO-policy', evidenceRef: 'synthetic-RO-product-receipt', recognizedAt: (await admin.query('SELECT recognized_at::text AS at FROM product_sale_events WHERE order_id=$1',[o.id])).rows[0].at, orderItemId: item.id, eligibility: { hs: true, hg: Array(10).fill(true), hsu: true }, closingOrdinal: null }); return o.id as string;
    }
    await t.test('RO 12 separate rates, zero disables, flat HS, unchanged closings/matrix, unresolved attribution blocked', async () => {
      const before = await admin.query('SELECT * FROM member_closing_totals ORDER BY member_id'); const matrices = (await admin.query('SELECT count(*) FROM hsu_matrix_positions')).rows[0].count;
      assert.deepEqual((await engine.process(await ro(firstChild.memberId))).allocations, []);
      assert.equal((await call({ action: 'commissionConfig', packageId: roPackage, expectedVersion: 1, rates: { hsRo: '19', hg: Array.from({ length: 10 }, (_, i) => String(i + 1)), hsu: '7' }, reason: 'Synthetic independent RO rates' })).status, 200);
      await publish(roPackage,1);
      const order = await ro(firstChild.memberId);
      await assert.rejects(engine.process(order), { code: 'ATTRIBUTION_UNDECIDED' });
      sales.get(order)!.roMatrixPositionId = (await admin.query('SELECT id FROM hsu_matrix_positions WHERE member_id=$1', [firstChild.memberId])).rows[0].id;
      const retries=await Promise.all([engine.process(order),engine.process(order)]);assert.equal(retries.filter(r=>r.replayed).length,1);
      const result = retries[0]; assert.equal(result.allocations[0].amountIdr, '19'); assert.equal(result.allocations.at(-1)?.beneficiaryId, owner.id);
      assert.equal(result.allocations.at(-1)?.amountIdr, '7'); assert.equal(result.allocations.length, 12);
      assert.deepEqual((await admin.query('SELECT * FROM member_closing_totals ORDER BY member_id')).rows, before.rows);
      assert.equal((await admin.query('SELECT count(*) FROM hsu_matrix_positions')).rows[0].count, matrices);
    });
    await t.test('allocation failure rolls back run, matrix and closing; caller transaction also protected', async () => {
      const sale = await registration(owner); const before = (await admin.query('SELECT valid_closings FROM member_closing_totals WHERE member_id=$1', [owner.id])).rows[0].valid_closings;
      await admin.query("CREATE FUNCTION fail_test_allocation() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'Synthetic allocation failure';END$$; CREATE TRIGGER fail_test_allocation BEFORE INSERT ON commission_allocations FOR EACH ROW EXECUTE FUNCTION fail_test_allocation()");
      try {
        await assert.rejects(engine.process(sale.orderId));
        const client = await db.connect(); try { await client.query('BEGIN'); await assert.rejects(engine.process(sale.orderId, client)); await client.query('COMMIT'); } finally { client.release(); }
        assert.equal((await admin.query('SELECT count(*) FROM commission_runs WHERE order_id=$1', [sale.orderId])).rows[0].count, '0');
        assert.equal((await admin.query('SELECT valid_closings FROM member_closing_totals WHERE member_id=$1', [owner.id])).rows[0].valid_closings, before);
        assert.equal((await admin.query('SELECT count(*) FROM hsu_matrix_positions WHERE registration_id=$1', [sale.registrationId])).rows[0].count, '0');
      } finally { await admin.query('DROP TRIGGER fail_test_allocation ON commission_allocations; DROP FUNCTION fail_test_allocation()'); }
      await engine.process(sale.orderId);
    });
    await t.test('immutable allocations, unique keys, snapshot guards, safe rollback refusal and real dashboard scoping', async () => {
      const last = (await admin.query('SELECT * FROM commission_allocations ORDER BY id DESC LIMIT 1')).rows[0];
      await assert.rejects(admin.query('UPDATE commission_allocations SET amount_idr=1 WHERE id=$1', [last.id]));
      await assert.rejects(admin.query('DELETE FROM commission_runs'));
      await assert.rejects(admin.query('UPDATE member_closing_totals SET valid_closings=999 WHERE member_id=$1',[owner.id]));
      await assert.rejects(admin.query('DELETE FROM member_closing_totals WHERE member_id=$1',[owner.id]));
      await assert.rejects(admin.query("UPDATE order_items SET sku_ref='altered' WHERE id=$1",[last.order_item_id]));
      await assert.rejects(admin.query(`INSERT INTO commission_allocations(order_id,order_item_id,beneficiary_member_id,commission_kind,generation,amount_idr,registration_config_id,ro_config_id,hsu_matrix_position_id) SELECT order_id,order_item_id,beneficiary_member_id,commission_kind,generation,amount_idr,registration_config_id,ro_config_id,hsu_matrix_position_id FROM commission_allocations WHERE id=$1`, [last.id]));
      await assert.rejects(admin.query(await readFile(path.join(dir, '0018_eligible_product_sales.down.sql'), 'utf8'))); await admin.query('ROLLBACK');
      await assert.rejects(admin.query(await readFile(path.join(dir, '0017_commission_engine.down.sql'), 'utf8'))); await admin.query('ROLLBACK');
      const dashboard = createMemberDashboard(db, auth, purchases);
      const member = await dashboard.read(owner.cookie); assert.ok(member.commissions.recent.length); assert.equal(member.commissions.qualified, true);
      const own = await auth.withSession(owner.cookie, (client, actor) => readCommissionHistory(client, actor.memberId)); assert.deepEqual(member.commissions, own);
      const superadminView = await ops.read(sa.cookie); assert.equal(superadminView.commissions.recent.length, 20); assert.equal(superadminView.commissionConfigs.length, 2);
      assert.equal((await dashboard.read(sa.cookie)).commissions.recent.length, 0);
      await assert.rejects(dashboard.read(`${SESSION_COOKIE}=forged`));
      assert.equal((await call({action:'commissionConfig',packageId:roPackage,expectedVersion:2,rates:{hsRo:'9007199254740993',hg:Array(10).fill('0'),hsu:'0'},reason:'Synthetic bigint serialization regression'})).status,200);
      assert.equal((await ops.read(sa.cookie)).commissionConfigs.find(c=>c.packageId===roPackage)!.rates.hsRo,'9007199254740993');
    });
    await t.test('one-action Superadmin activation: versioned, atomic and historical',async t=>{
      const beforeHistory=(await admin.query('SELECT id,amount_idr,registration_config_id,ro_config_id FROM commission_allocations ORDER BY id')).rows;
      const current=(await ops.read(sa.cookie)).commissionConfigs.find(c=>c.packageId===registrationPackage)!;
      const oldRelease=(await admin.query('SELECT * FROM commission_plan_releases WHERE package_id=$1 ORDER BY version DESC LIMIT 1',[registrationPackage])).rows[0];
      const input={action:'commissionPlanActivate',packageId:registrationPackage,expectedConfigVersion:current.version,
        expectedReleaseVersion:oldRelease.version,rates:{hsFirst5:'123',hs6plus:'456',hg:Array(10).fill('0'),hsu:'0'}};
      await t.test('role, MFA, CSRF, complete rates and package SKU are required',async()=>{
        assert.equal((await call(input,owner.cookie)).status,403);
        assert.equal((await call(input,`${SESSION_COOKIE}=forged`)).status,401);
        assert.equal((await call(input,sa.cookie,'https://attacker.test')).status,403);
        assert.equal((await call({...input,documentRef:'fake'})).status,400);
        assert.equal((await call({...input,rates:{...input.rates,hg:Array(9).fill('0')}})).status,400);
        assert.equal((await call({...input,rates:{...input.rates,hsu:'-1'}})).status,400);
        assert.equal((await call(input)).status,400); // No official package SKU yet.
        assert.equal((await call({action:'commissionPlanDraft',packageId:registrationPackage})).status,400);
        assert.equal((await call({action:'commissionPlanApprove',draftId:'1'})).status,400);
      });
      await admin.query(`INSERT INTO package_specs(package_id,version,sku_ref,contents,value_idr,product_type,configured_by)
        VALUES($1,1,'synthetic-approved-sku','Isolated physical product',100000,'PHYSICAL',$2)`,[registrationPackage,sa.id]);
      await admin.query(`INSERT INTO package_specs(package_id,version,sku_ref,contents,value_idr,product_type,configured_by)
        VALUES($1,1,'synthetic-approved-ro','Isolated RO product',100000,'PHYSICAL',$2)`,[roPackage,sa.id]);
      await t.test('audit failure rolls back both config and release',async()=>{
        const before=(await admin.query('SELECT count(*) FROM registration_commission_configs WHERE package_id=$1',[registrationPackage])).rows[0].count;
        await admin.query("CREATE FUNCTION fail_direct_plan_audit() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'Synthetic audit failure';END$$;CREATE TRIGGER fail_direct_plan_audit BEFORE INSERT ON commission_config_audit FOR EACH ROW EXECUTE FUNCTION fail_direct_plan_audit()");
        try{assert.equal((await call(input)).status,503);}
        finally{await admin.query('DROP TRIGGER fail_direct_plan_audit ON commission_config_audit;DROP FUNCTION fail_direct_plan_audit()');}
        assert.equal((await admin.query('SELECT count(*) FROM registration_commission_configs WHERE package_id=$1',[registrationPackage])).rows[0].count,before);
        assert.equal((await admin.query('SELECT id FROM commission_plan_releases WHERE package_id=$1 ORDER BY version DESC LIMIT 1',[registrationPackage])).rows[0].id,oldRelease.id);
      });
      let first!:Record<string,unknown>;
      await t.test('concurrent activation creates one release and preserves history',async()=>{
        const responses=await Promise.all([call(input),call(input)]);
        assert.deepEqual(responses.map(r=>r.status).sort(),[200,409]);
        first=await responses.find(r=>r.status===200)!.json();
        const release=(await admin.query('SELECT * FROM commission_plan_releases WHERE id=$1',[first.id])).rows[0];
        assert.equal(release.version,oldRelease.version+1);
        assert.equal(release.enabled,true);assert.equal(release.recorded_by,sa.id);
        assert.equal(release.sku_ref,'synthetic-approved-sku');assert.equal(release.document_ref,null);
        assert.equal(release.business_approval_ref,null);assert.equal(release.finance_approval_ref,null);
        assert.equal((await admin.query('SELECT count(*) FROM commission_config_audit WHERE registration_config_id=$1',[release.registration_config_id])).rows[0].count,'1');
        assert.equal((await admin.query('SELECT count(*) FROM commission_plan_releases WHERE package_id=$1 AND version=$2',[registrationPackage,release.version])).rows[0].count,'1');
        assert.deepEqual((await admin.query('SELECT id,amount_idr,registration_config_id,ro_config_id FROM commission_allocations ORDER BY id')).rows,beforeHistory);
        await assert.rejects(admin.query('UPDATE commission_plan_releases SET sku_ref=$2 WHERE id=$1',[release.id,'tampered']));
        await assert.rejects(admin.query(await readFile(path.join(dir,'0032_direct_commission_activation.down.sql'),'utf8')));await admin.query('ROLLBACK');
      });
      await t.test('new edit appends plan, old plan and allocations remain unchanged',async()=>{
        const next={...input,expectedConfigVersion:Number(current.version)+1,expectedReleaseVersion:Number(first.version),
          rates:{...input.rates,hs6plus:'789'}};
        assert.equal((await call(next)).status,200);
        const second=await (await call({...next,expectedConfigVersion:Number(current.version)+2,expectedReleaseVersion:Number(first.version)+1})).json();
        assert.equal(second.version,Number(first.version)+2);
        const old=(await admin.query('SELECT enabled,sku_ref FROM commission_plan_releases WHERE id=$1',[first.id])).rows[0];
        assert.equal(old.enabled,true);assert.equal(old.sku_ref,'synthetic-approved-sku');
        assert.deepEqual((await admin.query('SELECT id,amount_idr,registration_config_id,ro_config_id FROM commission_allocations ORDER BY id')).rows,beforeHistory);
        const view=await ops.read(sa.cookie);assert.ok(view.commissionPlans.audit.some(a=>a.event==='PLAN_ACTIVATED'&&a.actor===sa.id));
        const sale=await registration(owner);const result=await createProductSales(db).engine.process(sale.orderId);
        assert.equal(result.allocations.find(a=>a.kind==='HS')!.amountIdr,'789');
        assert.equal((await createProductSales(db).engine.process(sale.orderId)).replayed,true);
      });
      await t.test('RO 12 rates use the same direct action; digital SKU stays blocked',async()=>{
        const ro=(await ops.read(sa.cookie)).commissionConfigs.find(c=>c.packageId===roPackage)!;
        const version=(await admin.query('SELECT version FROM commission_plan_releases WHERE package_id=$1 ORDER BY version DESC LIMIT 1',[roPackage])).rows[0].version;
        const response=await call({action:'commissionPlanActivate',packageId:roPackage,expectedConfigVersion:ro.version,expectedReleaseVersion:version,
          rates:{hsRo:'19',hg:Array.from({length:10},(_,i)=>String(i+1)),hsu:'0'}});
        assert.equal(response.status,200);
        const release=(await admin.query('SELECT ro_config_id,registration_config_id FROM commission_plan_releases WHERE id=$1',[(await response.json()).id])).rows[0];
        assert.ok(release.ro_config_id);assert.equal(release.registration_config_id,null);
        await admin.query(`INSERT INTO package_specs(package_id,version,sku_ref,contents,value_idr,product_type,configured_by)
          VALUES($1,2,'digital-pending','Isolated digital product',100000,'DIGITAL',$2)`,[roPackage,sa.id]);
        assert.equal((await call({action:'commissionPlanActivate',packageId:roPackage,expectedConfigVersion:Number(ro.version)+1,expectedReleaseVersion:version+1,
          rates:{hsRo:'0',hg:Array(10).fill('0'),hsu:'0'}})).status,400);
      });
      await t.test('stale MFA and revoked session cannot activate',async()=>{
        const sessionId=sa.cookie.split('=')[1].split('.')[0];
        await admin.query("UPDATE auth_sessions SET mfa_verified_at=clock_timestamp()-interval '10 minutes' WHERE id=$1",[sessionId]);
        assert.equal((await call(input)).status,403);
        await admin.query('UPDATE auth_sessions SET mfa_verified_at=clock_timestamp() WHERE id=$1',[sessionId]);
        await auth.logout(sa.cookie);assert.equal((await call(input)).status,401);
      });
    });
  } finally { if (pool) await pool.end(); await admin.query('ROLLBACK'); if (schema) await admin.query(`DROP SCHEMA ${schema} CASCADE`); await admin.end(); }
});
