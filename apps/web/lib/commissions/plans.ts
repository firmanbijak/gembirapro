import type { PoolClient } from 'pg';
import type { createLoginService } from '../auth/service.ts';
import { LoginError } from '../auth/primitives.ts';
import { validId } from '../vouchers/purchase-primitives.ts';
import type { PackageKind } from './rules.ts';
export type PlanRelease = { id: string; registration_config_id: string | null; ro_config_id: string | null; sku_ref: string; product_type: 'PHYSICAL' | 'DIGITAL'; enabled: boolean };
export async function activePlanAt(db: PoolClient, packageId: string, at: string): Promise<PlanRelease | null> {
  const row = (await db.query<PlanRelease>(`SELECT id,registration_config_id,ro_config_id,sku_ref,product_type,enabled FROM commission_plan_releases
    WHERE package_id=$1 AND effective_at<=$2 ORDER BY effective_at DESC,id DESC LIMIT 1`, [packageId, at])).rows[0];
  return row?.enabled ? row : null;
}
export type ApprovedPlanRecord = {
  packageId: string; configId: string; expectedVersion: number | null; ruleVersion: 'PRD-v0.4-Q5';
  skuRef: string; productType: 'PHYSICAL' | 'DIGITAL'; documentRef: string; documentSha256: string;
  businessApprovalRef: string; financeApprovalRef: string; skuApprovalRef: string;
  enabled: boolean; officiallyApproved: true; reason: string;
};
const text = (s: unknown): s is string => typeof s === 'string' && !!s.trim() && Buffer.byteLength(s) <= 1000 && !/[\r\n\0]/.test(s);
/** Internal operations: records existing signed-off evidence, not a legal/finance approval.
 * No public publishing API, seeded document, example plan or default rates.
 */
export function createPlanRegistry(auth: Pick<ReturnType<typeof createLoginService>, 'withSession'>) {
  return {
    async recordApproved(cookie: string | null, input: ApprovedPlanRecord, client?: PoolClient) {
      const value = Object.freeze({ ...input });
      if (!validId(value.packageId) || !validId(value.configId) || value.ruleVersion !== 'PRD-v0.4-Q5' || value.officiallyApproved !== true
        || !['PHYSICAL', 'DIGITAL'].includes(value.productType) || typeof value.enabled !== 'boolean'
        || !(value.expectedVersion === null || (Number.isSafeInteger(value.expectedVersion) && value.expectedVersion > 0))
        || ![value.skuRef, value.documentRef, value.businessApprovalRef, value.financeApprovalRef, value.skuApprovalRef, value.reason].every(text)
        || Buffer.byteLength(value.skuRef) > 200 || !/^[a-f0-9]{64}$/i.test(value.documentSha256)) throw new LoginError('INVALID_INPUT');
      return auth.withSession(cookie, async (db, actor) => {
        if (actor.role !== 'Superadmin' || !actor.freshMfa) throw new LoginError('FORBIDDEN');
        const pkg = (await db.query<{ kind: PackageKind }>('SELECT kind FROM packages WHERE id=$1 FOR UPDATE', [value.packageId])).rows[0];
        if (!pkg) throw new LoginError('INVALID_INPUT');
        const previous = (await db.query<{ version: number }>('SELECT version FROM commission_plan_releases WHERE package_id=$1 ORDER BY version DESC LIMIT 1', [value.packageId])).rows[0];
        if ((previous?.version ?? null) !== value.expectedVersion) throw new LoginError('INVALID_INPUT');
        return (await db.query<{ id: string; version: number }>(`INSERT INTO commission_plan_releases(package_id,version,registration_config_id,ro_config_id,rule_version,sku_ref,product_type,
          document_ref,document_sha256,business_approval_ref,finance_approval_ref,sku_approval_ref,enabled,recorded_by,reason)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,decode($9,'hex'),$10,$11,$12,$13,$14,$15) RETURNING id,version`,
        [value.packageId, (previous?.version ?? 0) + 1, pkg.kind === 'REGISTRATION' ? value.configId : null, pkg.kind === 'RO' ? value.configId : null,
          value.ruleVersion, value.skuRef, value.productType, value.documentRef, value.documentSha256, value.businessApprovalRef, value.financeApprovalRef, value.skuApprovalRef, value.enabled, actor.memberId, value.reason])).rows[0];
      },client);
    },
  };
}
