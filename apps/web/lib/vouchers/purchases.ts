import { requireSensitiveSession } from '../auth/sensitive-session.ts';
import { randomBytes } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import type { createLoginService, AuthenticatedSession } from "../auth/service.ts";
import { verificationTransaction } from "../verification/service.ts";
import { buyerRole, validId, validateGroup, validatePayment, sha256, encryptVoucherCode, decryptVoucherCode,
  VoucherPurchaseError, unavailableCompanyPaymentAdapter, type GroupInput, type CompanyPaymentAdapter,
  type VerifiedCompanyPayment } from "./purchase-primitives.ts";

type GroupRow = { id: string; code: string; version: number; buyer_role: string; value_group_ref: string; pin_type_version: number|null; pin_value_idr:string|null;
  voucher_quantity: number; gross_total_idr: string; rebate_idr: string; payable_total_idr: string; enabled: boolean };
type PurchaseRow = { order_id: string; buyer_member_id: string; group_id: string; status: string;
  voucher_quantity: number; payable_total_idr: string };
type PaymentRow = { id: string; order_id: string; provider: string; transaction_ref: string; amount_idr: string; verified_at: Date };

export function createVoucherPurchaseService(options: {
  pool: Pool; auth: Pick<ReturnType<typeof createLoginService>, "withSession">; codeSecret: string;
  payments?: CompanyPaymentAdapter;
}) {
  const { pool, auth, codeSecret } = options;
  if (Buffer.byteLength(codeSecret) < 32) throw new VoucherPurchaseError("UNAVAILABLE");
  const adapter = options.payments ?? unavailableCompanyPaymentAdapter;
  async function activeBuyer(db: PoolClient, actor: AuthenticatedSession) {
    if (!buyerRole(actor.role)) throw new VoucherPurchaseError("FORBIDDEN");
    const row = await db.query("SELECT status FROM members WHERE id=$1 FOR SHARE", [actor.memberId]);
    if (row.rows[0]?.status !== "Aktif") throw new VoucherPurchaseError("FORBIDDEN");
  }
  const purchaseResult = (row: PurchaseRow, replayed: boolean) => ({ orderId: row.order_id, status: row.status,
    voucherQuantity: row.voucher_quantity, amountIdr: row.payable_total_idr, replayed });
  async function loadPurchase(db: PoolClient, orderId: string): Promise<PurchaseRow> {
    const found = await db.query<PurchaseRow>(`SELECT d.*,o.status,g.voucher_quantity,g.payable_total_idr
      FROM voucher_purchase_details d JOIN orders o ON o.id=d.order_id
      JOIN voucher_purchase_groups g ON g.id=d.group_id WHERE d.order_id=$1 FOR UPDATE OF o`, [orderId]);
    if (!found.rows[0]) throw new VoucherPurchaseError("PAYMENT_REJECTED");
    return found.rows[0];
  }
  function samePayment(row: PaymentRow, value: VerifiedCompanyPayment) {
    return row.order_id === value.orderId && row.provider === value.provider
      && row.transaction_ref === value.transactionRef && row.amount_idr === value.amountIdr;
  }
  async function issue(db: PoolClient, purchase: PurchaseRow, payment: PaymentRow) {
    // Bounded batches keep code generation/encryption memory small on the 2 GB VPS.
    for (let offset = 0; offset < purchase.voucher_quantity; offset += 128) {
      const codes = Array.from({ length: Math.min(128, purchase.voucher_quantity - offset) }, () => randomBytes(32).toString("base64url"));
      const hashes = codes.map(sha256); const byHash = new Map(hashes.map((hash, i) => [hash.toString("hex"), i]));
      const issued = await db.query<{ id: string; code_hash: Buffer }>(`INSERT INTO vouchers(code_hash,payment_confirmed_at)
        SELECT h,(SELECT verified_at FROM payments WHERE id=$2) FROM unnest($1::bytea[]) AS h RETURNING id,code_hash`, [hashes, payment.id]);
      const ids: string[] = []; const ordinals: number[] = []; const ciphertexts: Buffer[] = [];
      for (const row of issued.rows) {
        const index = byHash.get(row.code_hash.toString("hex"))!;
        ids.push(row.id); ordinals.push(offset + index + 1); ciphertexts.push(encryptVoucherCode(codeSecret, row.id, codes[index]));
      }
      await db.query(`INSERT INTO voucher_purchase_issuances(voucher_id,order_id,payment_id,ordinal,code_ciphertext)
        SELECT v,$4,$5,n,c FROM unnest($1::bigint[],$2::int[],$3::bytea[]) AS x(v,n,c)`,
      [ids, ordinals, ciphertexts, purchase.order_id, payment.id]);
      await db.query(`INSERT INTO voucher_ownerships(voucher_id,owner_member_id,verification_ref)
        SELECT v,$2,$3 FROM unnest($1::bigint[]) AS v`, [ids, purchase.buyer_member_id, `company-payment:${payment.id}`]);
    }
  }
  return {
    async configureGroup(cookie: string | null, input: GroupInput) {
      const value = validateGroup(input);
      return auth.withSession(cookie, async (db, actor) => {
        if (actor.role !== "Superadmin") throw new VoucherPurchaseError("FORBIDDEN");
        if (!actor.freshMfa) throw new VoucherPurchaseError("MFA_REQUIRED");
        const pinType=(await db.query<{version:number;value_idr:string;enabled:boolean}>(
          'SELECT version,value_idr,enabled FROM pin_types WHERE code=$1 ORDER BY version DESC LIMIT 1 FOR SHARE',
          [value.valueGroupRef])).rows[0];
        if(!pinType?.enabled)throw new VoucherPurchaseError('GROUP_UNAVAILABLE');
        await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [`vc-group:${value.code}:${value.buyerRole}`]);
        const inserted = await db.query<{ id: string; version: number }>(`INSERT INTO voucher_purchase_groups
          (code,version,buyer_role,value_group_ref,minimum_vouchers,voucher_quantity,gross_total_idr,rebate_idr,enabled,configured_by,reason,pin_type_version,pin_value_idr)
          VALUES($1,(SELECT coalesce(max(version),0)+1 FROM voucher_purchase_groups WHERE code=$1 AND buyer_role=$2),$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
          RETURNING id,version`, [value.code,value.buyerRole,value.valueGroupRef,value.minimumVouchers,value.voucherQuantity,
          value.grossTotalIdr,value.rebateIdr,value.enabled,actor.memberId,value.reason,pinType.version,pinType.value_idr]);
        return inserted.rows[0];
      });
    },
    async createOrder(cookie: string | null, input: { groupId: string; idempotencyKey: string }, client?: PoolClient) {
      if (!input || Object.keys(input).sort().join(",") !== "groupId,idempotencyKey"
          || !validId(input.groupId) || typeof input.idempotencyKey !== "string"
          || !/^[A-Za-z0-9._:-]{8,128}$/.test(input.idempotencyKey)) throw new VoucherPurchaseError("INVALID_INPUT");
      const groupId = input.groupId; const key = sha256(input.idempotencyKey);
      return auth.withSession(cookie, async (db, actor) => {
        requireSensitiveSession(actor);
        await activeBuyer(db, actor);
        await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [`vc-order:${actor.memberId}:${key.toString("hex")}`]);
        const previous = await db.query<{ order_id: string; group_id: string }>(
          "SELECT order_id,group_id FROM voucher_purchase_details WHERE buyer_member_id=$1 AND key_hash=$2", [actor.memberId, key]);
        if (previous.rows[0]) {
          if (previous.rows[0].group_id !== groupId) throw new VoucherPurchaseError("IDEMPOTENCY_CONFLICT");
          return purchaseResult(await loadPurchase(db, previous.rows[0].order_id), true);
        }
        const selected = await db.query<GroupRow>("SELECT * FROM voucher_purchase_groups WHERE id=$1", [groupId]);
        const group = selected.rows[0];
        if (!group || group.buyer_role !== actor.role) throw new VoucherPurchaseError("GROUP_UNAVAILABLE");
        const type=(await db.query<{version:number;enabled:boolean;value_idr:string}>(
          'SELECT version,enabled,value_idr FROM pin_types WHERE code=$1 ORDER BY version DESC LIMIT 1 FOR SHARE',
          [group.value_group_ref])).rows[0];
        if(!type?.enabled || type.version!==group.pin_type_version || type.value_idr!==group.pin_value_idr)
          throw new VoucherPurchaseError('GROUP_UNAVAILABLE');
        await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [`vc-group:${group.code}:${group.buyer_role}`]);
        const current = await db.query<{ id: string; enabled: boolean }>(`SELECT id,enabled FROM voucher_purchase_groups
          WHERE code=$1 AND buyer_role=$2 ORDER BY version DESC LIMIT 1`, [group.code,group.buyer_role]);
        if (current.rows[0]?.id !== groupId || !current.rows[0].enabled) throw new VoucherPurchaseError("GROUP_UNAVAILABLE");
        const order = await db.query<{ id: string }>(`INSERT INTO orders(member_id,package_id,kind,status)
          VALUES($1,NULL,'VOUCHER_PURCHASE','payment_pending') RETURNING id`, [actor.memberId]);
        const id = order.rows[0].id;
        await db.query("INSERT INTO voucher_purchase_details(order_id,buyer_member_id,group_id,key_hash) VALUES($1,$2,$3,$4)", [id,actor.memberId,groupId,key]);
        await db.query(`INSERT INTO order_items(order_id,sku_ref,quantity,line_total_idr,product_type_snapshot)
          VALUES($1,$2,$3,$4,'VOUCHER')`, [id,`VC-GROUP:${groupId}`,group.voucher_quantity,group.payable_total_idr]);
        return purchaseResult({ order_id:id,buyer_member_id:actor.memberId,group_id:groupId,status:"payment_pending",
          voucher_quantity:group.voucher_quantity,payable_total_idr:group.payable_total_idr }, false);
      }, client);
    },
    async confirmPayment(notification: unknown, client?: PoolClient) {
      // Verification is outside locks; only a configured server adapter can attest settlement.
      const signal = AbortSignal.timeout(10_000);
      let value: VerifiedCompanyPayment;
      try { value = validatePayment(await Promise.race([adapter.verify(notification, signal),
        new Promise<never>((_, reject) => signal.addEventListener("abort", () => reject(new VoucherPurchaseError("UNAVAILABLE")), { once:true }))])); }
      catch (error) { if (error instanceof VoucherPurchaseError) throw error; throw new VoucherPurchaseError("PAYMENT_REJECTED"); }
      const settle = async (db: PoolClient) => {
        // Lock both external identifiers before the order. Full unique keys remain authoritative.
        const locks = [`vc-event:${JSON.stringify([value.provider,value.eventRef])}`,`vc-txn:${JSON.stringify([value.provider,value.transactionRef])}`].sort();
        for (const key of locks) await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [key]);
        const purchase = await loadPurchase(db,value.orderId);
        if (purchase.payable_total_idr !== value.amountIdr) throw new VoucherPurchaseError("PAYMENT_REJECTED");
        const event = await db.query<PaymentRow>(`SELECT p.* FROM payment_events e JOIN payments p ON p.id=e.payment_id
          WHERE e.provider=$1 AND e.event_ref=$2`, [value.provider,value.eventRef]);
        if (event.rows[0]) {
          if (!samePayment(event.rows[0],value)) throw new VoucherPurchaseError("IDEMPOTENCY_CONFLICT");
          return purchaseResult(purchase,true);
        }
        const existing = await db.query<PaymentRow>(`SELECT * FROM payments WHERE order_id=$1
          OR (provider=$2 AND transaction_ref=$3)`, [value.orderId,value.provider,value.transactionRef]);
        if (existing.rows.length) {
          if (existing.rows.length !== 1 || !samePayment(existing.rows[0],value) || purchase.status !== "paid") {
            throw new VoucherPurchaseError("IDEMPOTENCY_CONFLICT");
          }
          await db.query("INSERT INTO payment_events(provider,event_ref,payment_id) VALUES($1,$2,$3)", [value.provider,value.eventRef,existing.rows[0].id]);
          return purchaseResult(purchase,true);
        }
        if (purchase.status !== "payment_pending") throw new VoucherPurchaseError("PAYMENT_REJECTED");
        const payment = (await db.query<PaymentRow>(`INSERT INTO payments(order_id,provider,transaction_ref,amount_idr,currency)
          VALUES($1,$2,$3,$4,'IDR') RETURNING *`, [value.orderId,value.provider,value.transactionRef,value.amountIdr])).rows[0];
        await db.query("INSERT INTO payment_events(provider,event_ref,payment_id) VALUES($1,$2,$3)", [value.provider,value.eventRef,payment.id]);
        await issue(db,purchase,payment);
        await db.query("UPDATE orders SET status='paid' WHERE id=$1", [value.orderId]);
        return purchaseResult({ ...purchase,status:"paid" },false);
      };
      return client ? settle(client) : verificationTransaction(pool, settle);
    },
    async wallet(cookie: string | null, input: { afterId?: string; limit?: number } = {}) {
      const { afterId,limit=25 } = input;
      if ((afterId !== undefined && !validId(afterId)) || !Number.isInteger(limit) || limit<1 || limit>100) throw new VoucherPurchaseError("INVALID_INPUT");
      return auth.withSession(cookie, async (db, actor) => {
        await activeBuyer(db,actor);
        const candidates = await db.query<{ voucher_id: string }>(`SELECT voucher_id FROM voucher_ownerships
          WHERE owner_member_id=$1 AND voucher_id>$2 ORDER BY voucher_id LIMIT $3`, [actor.memberId,afterId??"0",limit]);
        const ids = candidates.rows.map(r=>r.voucher_id);
        await db.query("SELECT id FROM vouchers WHERE id=ANY($1::bigint[]) ORDER BY id FOR SHARE",[ids]);
        const rows = await db.query<{ id:string; code_ciphertext:Buffer|null; status:string; value_group_ref:string|null; pin_value_idr:string|null }>(`SELECT v.id,i.code_ciphertext,g.value_group_ref,g.pin_value_idr,
          CASE WHEN r.voucher_id IS NOT NULL OR ro.voucher_id IS NOT NULL THEN 'Redeemed' WHEN v.blocked_at IS NOT NULL THEN 'Blocked'
               WHEN v.payment_confirmed_at IS NULL THEN 'Unpaid' ELSE 'Available' END AS status
          FROM vouchers v JOIN voucher_ownerships w ON w.voucher_id=v.id
          LEFT JOIN voucher_redemptions r ON r.voucher_id=v.id
          LEFT JOIN ro_pin_redemptions ro ON ro.voucher_id=v.id
          LEFT JOIN voucher_purchase_issuances i ON i.voucher_id=v.id
          LEFT JOIN voucher_purchase_details d ON d.order_id=i.order_id
          LEFT JOIN voucher_purchase_groups g ON g.id=d.group_id
          WHERE v.id=ANY($1::bigint[]) AND w.owner_member_id=$2 ORDER BY v.id FOR SHARE OF w`, [ids,actor.memberId]);
        const available = (await db.query<{ count:string }>(`SELECT count(*) FROM voucher_ownerships w JOIN vouchers v ON v.id=w.voucher_id
          WHERE w.owner_member_id=$1 AND v.payment_confirmed_at IS NOT NULL AND v.blocked_at IS NULL
          AND NOT EXISTS(SELECT 1 FROM voucher_redemptions r WHERE r.voucher_id=v.id)
          AND NOT EXISTS(SELECT 1 FROM ro_pin_redemptions r WHERE r.voucher_id=v.id)`,[actor.memberId])).rows[0].count;
        return { available, vouchers:rows.rows.map(row=>({ voucherId:row.id,status:row.status,valueGroupRef:row.value_group_ref,pinValueIdr:row.pin_value_idr,
          code:row.status === "Available" && row.code_ciphertext ? decryptVoucherCode(codeSecret,row.id,row.code_ciphertext) : null })),
          nextAfterId:ids.length === limit ? ids[ids.length-1] : null };
      });
    },
  };
}
