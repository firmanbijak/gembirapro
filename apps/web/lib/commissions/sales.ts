import type { Pool, PoolClient } from 'pg';
import { createCommissionEngine, type ProductSaleSource, type RecognizedProductSale } from './engine.ts';
import { activePlanAt } from './plans.ts';
import { CommissionError } from './rules.ts';
import { lockActiveMember } from '../member-api/status.ts';
import { verificationTransaction } from '../verification/service.ts';
import { unavailableCompanyPaymentAdapter, validatePayment, VoucherPurchaseError, type CompanyPaymentAdapter, type VerifiedCompanyPayment } from '../vouchers/purchase-primitives.ts';

type Order = { id: string; kind: string; member_id: string; package_id: string };
/** PostgreSQL is the authority. The caller supplies only an order ID, never verified flags. */
export function databaseProductSaleSource(): ProductSaleSource {
  return {
    async verify(db, orderId) {
      const order = (await db.query<Order>('SELECT id,kind,member_id,package_id FROM orders WHERE id=$1', [orderId])).rows[0];
      if (!order || !['REGISTRATION', 'RO'].includes(order.kind)) return null;
      const proof = order.kind === 'REGISTRATION'
        ? (await db.query<{ evidence: string }>("SELECT 'company-payment:'||payment_id AS evidence FROM registration_product_receipt($1)", [orderId])).rows[0]
        : (await db.query<{ evidence: string }>(`SELECT 'ro-payment:'||r.order_id AS evidence FROM ro_payment_receipts r JOIN orders o ON o.id=r.order_id WHERE r.order_id=$1 AND o.status='paid'
          UNION ALL SELECT 'paid-pin:'||r.payment_id AS evidence FROM ro_pin_redemptions r JOIN orders o ON o.id=r.order_id AND o.status='paid'
          JOIN order_shipments s ON s.order_id=r.order_id AND s.ro_voucher_id=r.voucher_id WHERE r.order_id=$1`, [orderId])).rows[0];
      if (!proof) return null;
      const event=(await db.query<{at:string}>('SELECT recognized_at::text AS at FROM product_sale_events WHERE order_id=$1',[orderId])).rows[0];
      if(!event)return null;
      const at=event.at;
      const plan = await activePlanAt(db, order.package_id, at);
      let itemId: string | null = null;
      if (plan) {
        let items = (await db.query<{ id: string; sku_ref: string; product_type_snapshot: string; quantity: number }>('SELECT id,sku_ref,product_type_snapshot,quantity FROM order_items WHERE order_id=$1 ORDER BY id FOR SHARE', [orderId])).rows;
        if (!items.length && order.kind === 'REGISTRATION') {
          // One package is already settled by its VC. Zero is the ADDITIONAL charge,
          // not an invented retail price or a new payment for that product.
          items = (await db.query<{ id: string; sku_ref: string; product_type_snapshot: string; quantity: number }>(`INSERT INTO order_items(order_id,sku_ref,quantity,line_total_idr,product_type_snapshot)
            VALUES($1,$2,1,0,$3) RETURNING id,sku_ref,product_type_snapshot,quantity`, [orderId, plan.sku_ref, plan.product_type])).rows;
        }
        if (items.length !== 1 || items[0].sku_ref !== plan.sku_ref || items[0].product_type_snapshot !== plan.product_type
          || (order.kind === 'REGISTRATION' && items[0].quantity !== 1)) throw new CommissionError('INELIGIBLE_SOURCE');
        itemId = items[0].id;
      }
      const result: RecognizedProductSale = { sourceRef: `product-sale:${orderId}`, policyRef: plan ? `approved-plan:${plan.id}` : 'O-009:no-active-plan',
        evidenceRef: proof.evidence, recognizedAt: at, orderItemId: itemId, approvedConfigId: plan ? plan.registration_config_id ?? plan.ro_config_id : null,
        planReleaseId: plan?.id ?? null, closingOrdinal: null, eligibility: { hs: true, hg: Array(10).fill(true), hsu: true } };
      if (plan && order.kind === 'RO') {
        const position = (await db.query<{ id: string; depth: number }>('SELECT id,depth FROM hsu_matrix_positions WHERE member_id=$1', [order.member_id])).rows[0];
        // Non-root positions have a unique existing owner. Root/absent attribution
        // with a positive HSU rate stays TBD; the engine rejects that case.
        if (position && position.depth > 0) result.roMatrixPositionId = position.id;
      }
      return result;
    },
  };
}
async function emitProductSale(db:PoolClient,orderId:string){
  const order=(await db.query<{kind:string;sponsor_id:string|null}>(`SELECT o.kind,m.sponsor_id FROM orders o JOIN members m ON m.id=o.member_id WHERE o.id=$1 FOR UPDATE OF o`,[orderId])).rows[0];
  if(!order)throw new CommissionError('INELIGIBLE_SOURCE');
  // Serialize direct closing recognition before assigning the server event time.
  if(order.kind==='REGISTRATION'&&order.sponsor_id){
    await db.query('INSERT INTO member_closing_totals(member_id) VALUES($1) ON CONFLICT DO NOTHING',[order.sponsor_id]);
    await db.query('SELECT member_id FROM member_closing_totals WHERE member_id=$1 FOR UPDATE',[order.sponsor_id]);
  }
  await db.query('INSERT INTO product_sale_events(order_id) VALUES($1) ON CONFLICT DO NOTHING',[orderId]);
}
export async function recognizeRegistrationProductSale(pool: Pool, db: PoolClient, orderId: string) {
  // Called after consent, verified contact, redeem, activation and shipment,
  // using the SAME application transaction. Missing provenance aborts activation.
  if (!(await db.query('SELECT 1 FROM registration_product_receipt($1)', [orderId])).rowCount) throw new CommissionError('INELIGIBLE_SOURCE');
  await emitProductSale(db,orderId);
  return createCommissionEngine(pool, databaseProductSaleSource()).process(orderId, db);
}
export async function recognizePinRepeatOrderSale(pool: Pool, db: PoolClient, orderId: string) {
  if (!(await db.query(`SELECT 1 FROM ro_pin_redemptions r JOIN order_shipments s
    ON s.order_id=r.order_id AND s.ro_voucher_id=r.voucher_id WHERE r.order_id=$1`,[orderId])).rowCount)
    throw new CommissionError('INELIGIBLE_SOURCE');
  await emitProductSale(db,orderId);
  return createCommissionEngine(pool,databaseProductSaleSource()).process(orderId,db);
}
function sameReceipt(row: { provider: string; transaction_ref: string; amount_idr: string; order_id: string }, value: VerifiedCompanyPayment) {
  return row.order_id === value.orderId && row.provider === value.provider && row.transaction_ref === value.transactionRef && row.amount_idr === value.amountIdr;
}
/** Internal verified-payment consumer. No HTTP route/provider is enabled by default. */
export function createProductSales(pool: Pool, roPayments: CompanyPaymentAdapter = unavailableCompanyPaymentAdapter) {
  const engine = createCommissionEngine(pool, databaseProductSaleSource());
  return {
    engine,
    async confirmRepeatOrderPayment(notification: unknown) {
      const signal = AbortSignal.timeout(10000);
      const value = validatePayment(await Promise.race([roPayments.verify(notification, signal), new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(new VoucherPurchaseError('UNAVAILABLE')), { once: true }))]));
      return verificationTransaction(pool, async db => {
        const locks = [`vc-event:${JSON.stringify([value.provider, value.eventRef])}`, `vc-txn:${JSON.stringify([value.provider, value.transactionRef])}`].sort();
        for (const key of locks) await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [key]);
        const hint = (await db.query<Order>("SELECT id,kind,member_id,package_id FROM orders WHERE id=$1 AND kind='RO'", [value.orderId])).rows[0];
        if (!hint || !await lockActiveMember(db, hint.member_id)) throw new CommissionError('INELIGIBLE_SOURCE');
        const order = (await db.query<{ status: string }>('SELECT status FROM orders WHERE id=$1 FOR UPDATE', [value.orderId])).rows[0];
        const prior = (await db.query<{ provider: string; transaction_ref: string; amount_idr: string; order_id: string }>('SELECT * FROM ro_payment_receipts WHERE order_id=$1 OR (provider=$2 AND (transaction_ref=$3 OR event_ref=$4))', [value.orderId, value.provider, value.transactionRef, value.eventRef])).rows;
        if (prior.length) {
          if (prior.length !== 1 || !sameReceipt(prior[0], value) || order.status !== 'paid') throw new VoucherPurchaseError('IDEMPOTENCY_CONFLICT');
          return engine.process(value.orderId, db);
        }
        await db.query('SELECT id FROM packages WHERE id=$1 FOR SHARE',[hint.package_id]);
        if (!['created', 'payment_pending'].includes(order.status)) throw new CommissionError('INELIGIBLE_SOURCE');
        await db.query("INSERT INTO ro_payment_receipts(order_id,provider,transaction_ref,event_ref,amount_idr,currency) VALUES($1,$2,$3,$4,$5,'IDR')", [value.orderId, value.provider, value.transactionRef, value.eventRef, value.amountIdr]);
        await db.query("UPDATE orders SET status='paid' WHERE id=$1", [value.orderId]);
        await emitProductSale(db,value.orderId);
        return engine.process(value.orderId, db);
      });
    },
  };
}
