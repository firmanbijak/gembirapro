import type { Pool, PoolClient } from 'pg';
import { activePlanAt } from './plans.ts';
import { validId } from '../vouchers/purchase-primitives.ts';
import { amount, CommissionError, planAllocations, type Allocation, type Eligibility, type MatrixPosition, type PackageKind, type Rates } from './rules.ts';

/** Implement ONLY with approved server-side sale recognition and per-SKU policy.
 * Never derive these claims from request bodies, voucher purchase, or registration alone.
 * verify must use durable approved events inside this transaction, without network I/O.
 * The source must reject refunds/disputes and unresolved eligibility/RO attribution.
 */
export type RecognizedProductSale = {
  sourceRef: string; policyRef: string; evidenceRef: string; approvedConfigId: string | null; planReleaseId: string | null; recognizedAt: string; orderItemId: string | null;
  eligibility: Eligibility; closingOrdinal: string | null;
  roMatrixPositionId?: string | null;
};
export type ProductSaleSource = { verify(db: PoolClient, orderId: string): Promise<RecognizedProductSale | null> };
type Order = { id: string; member_id: string; sponsor_id: string | null; package_id: string; kind: PackageKind; created_at: Date };
type ConfigurationRow = { id: string; hs_first5_idr?: string | null; hs_6plus_idr?: string | null; hs_idr?: string | null; hsu_idr: string | null }
  & Partial<Record<`hg_gen_${number}_idr`, string | null>>;
type PositionRow = { id: string; owner_member_id: string; root_member_id: string; depth: number };
const reference = (s: unknown): s is string => typeof s === 'string' && !!s.trim() && Buffer.byteLength(s) <= 200 && !s.includes('\0');
const position = (row: PositionRow): MatrixPosition => ({ id: row.id, ownerId: row.owner_member_id, rootId: row.root_member_id, depth: row.depth });
function assertSource(sale: RecognizedProductSale, order: Order) {
  if (![sale.sourceRef, sale.policyRef, sale.evidenceRef].every(reference) || (sale.approvedConfigId !== null && !validId(sale.approvedConfigId)) || (sale.orderItemId !== null && !validId(sale.orderItemId)) || (sale.planReleaseId !== null && !validId(sale.planReleaseId))
    || typeof sale.recognizedAt !== 'string' || !Number.isFinite(Date.parse(sale.recognizedAt))
    || Date.parse(sale.recognizedAt) < order.created_at.getTime() || Date.parse(sale.recognizedAt) > Date.now()
    || typeof sale.eligibility?.hs !== 'boolean' || typeof sale.eligibility.hsu !== 'boolean'
    || !Array.isArray(sale.eligibility.hg) || sale.eligibility.hg.length !== 10 || !Array.from(sale.eligibility.hg).every(v => typeof v === 'boolean')
    || (order.kind === 'REGISTRATION' ? (sale.closingOrdinal !== null && !validId(sale.closingOrdinal)) : sale.closingOrdinal !== null)) throw new CommissionError('INELIGIBLE_SOURCE');
}
async function configForSale(db: PoolClient, order: Pick<Order, 'package_id' | 'kind'>, sale: RecognizedProductSale) {
  const plan = await activePlanAt(db, order.package_id, sale.recognizedAt);
  if (!plan) {
    if (sale.approvedConfigId !== null || sale.planReleaseId !== null || sale.orderItemId !== null) throw new CommissionError('CONFIG_UNDECIDED');
    return null;
  }
  const id = order.kind === 'REGISTRATION' ? plan.registration_config_id : plan.ro_config_id;
  if (sale.planReleaseId !== plan.id || sale.approvedConfigId !== id || !sale.orderItemId) throw new CommissionError('CONFIG_UNDECIDED');
  const table = order.kind === 'REGISTRATION' ? 'registration_commission_configs' : 'ro_commission_configs';
  const config = (await db.query<ConfigurationRow>(`SELECT * FROM ${table} WHERE id=$1 AND package_id=$2`, [id, order.package_id])).rows[0];
  if (!config) throw new CommissionError('CONFIG_UNDECIDED');
  const rates: Rates = { hsFirst5: config.hs_first5_idr ?? null, hs6plus: config.hs_6plus_idr ?? null, hsRo: config.hs_idr ?? null,
    hg: Array.from({length:10},(_,i)=>config[`hg_gen_${i+1}_idr`] ?? null), hsu: config.hsu_idr };
  return { id:config.id, rates };
}
async function chainFor(db: PoolClient, memberId: string): Promise<string[]> {
  const rows = (await db.query<{ id: string; generation: number; path: string[]; cycle: boolean }>(`WITH RECURSIVE ancestors AS (
    SELECT m.id,m.sponsor_id,1 AS generation,ARRAY[$1::bigint,m.id] AS path,m.id=$1::bigint AS cycle FROM members m
    WHERE m.id=(SELECT sponsor_id FROM members WHERE id=$1)
    UNION ALL SELECT m.id,m.sponsor_id,a.generation+1,a.path||m.id,m.id=ANY(a.path)
    FROM ancestors a JOIN members m ON m.id=a.sponsor_id WHERE a.generation<10 AND NOT a.cycle
    ) SELECT id,generation,path,cycle FROM ancestors ORDER BY generation`, [memberId])).rows;
  if (rows.some(r => r.cycle)) throw new CommissionError('INELIGIBLE_SOURCE');
  return rows.map(r => r.id);
}
async function qualified(db: PoolClient, memberId: string) {
  return !!(await db.query('SELECT 1 FROM member_closing_totals WHERE member_id=$1 AND valid_closings>=5', [memberId])).rowCount;
}
async function makeRegistrationPosition(db: PoolClient, order: Order, ordinal: bigint): Promise<MatrixPosition | null> {
  const registration = (await db.query<{ id: string }>('SELECT id FROM registrations WHERE order_id=$1 AND member_id=$2', [order.id, order.member_id])).rows[0];
  if (!registration || !order.sponsor_id) throw new CommissionError('INELIGIBLE_SOURCE');
  // A child's sale must not precede recognition of its sponsor's registration.
  if ((await db.query(`SELECT 1 FROM registrations r WHERE r.member_id=$1 AND NOT EXISTS
    (SELECT 1 FROM commission_closings c WHERE c.registration_id=r.id)`, [order.sponsor_id])).rowCount) throw new CommissionError('ORDERING_REQUIRED');
  let row: PositionRow | undefined;
  if (ordinal > BigInt(5)) {
    row = (await db.query<PositionRow>(`INSERT INTO hsu_matrix_positions(owner_member_id,root_member_id,member_id,registration_id,depth)
      VALUES($1,$2,$2,$3,0) RETURNING *`, [order.sponsor_id, order.member_id, registration.id])).rows[0];
  } else {
    const parent = (await db.query<PositionRow>('SELECT * FROM hsu_matrix_positions WHERE member_id=$1', [order.sponsor_id])).rows[0];
    if (parent) row = (await db.query<PositionRow>(`INSERT INTO hsu_matrix_positions(owner_member_id,root_member_id,member_id,registration_id,parent_position_id,child_slot,depth)
      VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *`, [parent.owner_member_id, parent.root_member_id, order.member_id, registration.id, parent.id, Number(ordinal), parent.depth + 1])).rows[0];
  }
  return row ? position(row) : null;
}
async function roPosition(db: PoolClient, sale: RecognizedProductSale, order: Order, rates: Rates) {
  if (amount(rates.hsu) === BigInt(0) || !sale.eligibility.hsu) return null;
  // No inferred root/ancestor recipient in unresolved RO cases.
  if (sale.roMatrixPositionId === undefined) throw new CommissionError('ATTRIBUTION_UNDECIDED');
  if (sale.roMatrixPositionId === null) return null;
  if (!validId(sale.roMatrixPositionId)) throw new CommissionError('INELIGIBLE_SOURCE');
  const row = (await db.query<PositionRow>('SELECT * FROM hsu_matrix_positions WHERE id=$1 AND member_id=$2', [sale.roMatrixPositionId, order.member_id])).rows[0];
  if (!row) throw new CommissionError('INELIGIBLE_SOURCE');
  return position(row);
}
/** Internal consumer; live registration/verified RO use databaseProductSaleSource. */
export function createCommissionEngine(pool: Pool, source?: ProductSaleSource) {
  return {
    async process(orderId: string, client?: PoolClient): Promise<{ replayed: boolean; allocations: Allocation[] }> {
      if (!validId(orderId)) throw new CommissionError('INVALID_INPUT');
      if (!source) throw new CommissionError('SOURCE_UNAVAILABLE');
      const db = client ?? await pool.connect();
      try {
        if (client) await db.query('SAVEPOINT commission_engine'); else await db.query('BEGIN');
        const order = (await db.query<Order>(`SELECT o.id,o.member_id,o.package_id,o.kind,o.created_at,m.sponsor_id FROM orders o
          JOIN members m ON m.id=o.member_id WHERE o.id=$1 AND o.kind IN ('REGISTRATION','RO') FOR UPDATE OF o`, [orderId])).rows[0];
        if (!order) throw new CommissionError('INELIGIBLE_SOURCE');
        const existing = (await db.query<{ allocation_snapshot: Allocation[] }>('SELECT allocation_snapshot FROM commission_runs WHERE order_id=$1', [orderId])).rows[0];
        if (existing) { if (client) await db.query('RELEASE SAVEPOINT commission_engine'); else await db.query('COMMIT'); return { replayed: true, allocations: existing.allocation_snapshot }; }
        // Lock product snapshots before the trusted adapter examines SKU eligibility.
        const items = await db.query<{ id: string }>('SELECT id FROM order_items WHERE order_id=$1 ORDER BY id FOR SHARE', [orderId]);
        const sale = await source.verify(db, orderId);
        if (!sale) throw new CommissionError('INELIGIBLE_SOURCE');
        assertSource(sale, order);
        if (sale.orderItemId !== null && !items.rows.some(item => item.id === sale.orderItemId) && !(await db.query('SELECT 1 FROM order_items WHERE id=$1 AND order_id=$2 FOR SHARE',[sale.orderItemId,orderId])).rowCount) throw new CommissionError('INELIGIBLE_SOURCE');
        if (order.kind === 'REGISTRATION' && !(await db.query(`SELECT 1 FROM registrations r
          JOIN voucher_redemptions v ON v.registration_id=r.id AND v.voucher_id=r.voucher_id AND v.redeemed_by_member_id=r.member_id
          JOIN voucher_purchase_issuances i ON i.voucher_id=r.voucher_id
          JOIN payments p ON p.id=i.payment_id AND p.order_id=i.order_id
          JOIN voucher_purchase_details d ON d.order_id=i.order_id JOIN voucher_purchase_groups g ON g.id=d.group_id
          JOIN orders paid ON paid.id=i.order_id
          WHERE r.order_id=$1 AND p.verified_at IS NOT NULL AND p.currency='IDR' AND p.amount_idr=g.payable_total_idr
          AND paid.status='paid' AND EXISTS(SELECT 1 FROM payment_events e WHERE e.payment_id=p.id AND e.provider=p.provider) FOR SHARE OF paid`, [orderId])).rowCount) throw new CommissionError('INELIGIBLE_SOURCE');
        const config = await configForSale(db, order, sale);
        const configId = config?.id ?? null;
        const chain = await chainFor(db, order.member_id);
        let ordinal: bigint | null = null;
        if (order.kind === 'REGISTRATION') {
          if (!order.sponsor_id) throw new CommissionError('INELIGIBLE_SOURCE');
          await db.query('INSERT INTO member_closing_totals(member_id) VALUES($1) ON CONFLICT DO NOTHING', [order.sponsor_id]);
          const total = (await db.query<{ valid_closings: string }>('SELECT valid_closings FROM member_closing_totals WHERE member_id=$1 FOR UPDATE', [order.sponsor_id])).rows[0];
          ordinal = BigInt(total.valid_closings) + BigInt(1);
          // Authoritative source ordering prevents races/reordered delivery changing HS tiers.
          if (sale.closingOrdinal !== null && ordinal !== BigInt(sale.closingOrdinal)) throw new CommissionError('ORDERING_REQUIRED');
        }
        const matrix = order.kind === 'REGISTRATION' ? await makeRegistrationPosition(db, order, ordinal!) : config ? await roPosition(db, sale, order, config.rates) : null;
        const allocations = config ? planAllocations({ kind: order.kind, rates:config.rates, sponsorChain: chain, closingOrdinal: ordinal,
          eligibility: sale.eligibility, matrix, matrixOwnerQualified: matrix ? await qualified(db, matrix.ownerId) : false }) : [];
        await db.query(`INSERT INTO commission_runs(order_id,order_item_id,source_ref,policy_ref,evidence_ref,recognized_at,registration_config_id,ro_config_id,allocation_snapshot,calculation_snapshot,plan_release_id,state)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`, [orderId, sale.orderItemId, sale.sourceRef, sale.policyRef, sale.evidenceRef, sale.recognizedAt,
          order.kind === 'REGISTRATION' ? configId : null, order.kind === 'RO' ? configId : null, JSON.stringify(allocations), JSON.stringify({ ruleVersion: 'PRD-v0.4-Q5', sponsorChain: chain, closingOrdinal: ordinal?.toString() ?? null, eligibility: sale.eligibility, matrix }), sale.planReleaseId, config ? 'ALLOCATED' : 'NO_ACTIVE_PLAN']);
        if (ordinal !== null) {
          await db.query(`INSERT INTO commission_closings(registration_id,order_id,member_id,sponsor_id,ordinal)
            SELECT id,order_id,member_id,$2,$3 FROM registrations WHERE order_id=$1`, [orderId, order.sponsor_id, ordinal.toString()]);
          await db.query('UPDATE member_closing_totals SET valid_closings=$2 WHERE member_id=$1', [order.sponsor_id, ordinal.toString()]);
        }
        if (allocations.length) {
          await db.query(`INSERT INTO commission_allocations(order_id,order_item_id,beneficiary_member_id,commission_kind,generation,amount_idr,registration_config_id,ro_config_id,hsu_matrix_position_id)
            SELECT $1,$2,a."beneficiaryId"::bigint,a.kind,a.generation,a."amountIdr"::bigint,$3,$4,a."matrixPositionId"::bigint
            FROM jsonb_to_recordset($5::jsonb) AS a(kind text,generation int,"beneficiaryId" text,"amountIdr" text,"matrixPositionId" text)`,
          [orderId, sale.orderItemId, order.kind === 'REGISTRATION' ? configId : null, order.kind === 'RO' ? configId : null, JSON.stringify(allocations)]);
        }
        if (client) await db.query('RELEASE SAVEPOINT commission_engine'); else await db.query('COMMIT');
        return { replayed: false, allocations };
      } catch (error) { if (client) { await db.query('ROLLBACK TO SAVEPOINT commission_engine'); await db.query('RELEASE SAVEPOINT commission_engine'); } else await db.query('ROLLBACK'); throw error; }
      finally { if (!client) db.release(); }
    },
  };
}
