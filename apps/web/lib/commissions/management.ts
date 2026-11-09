import type { PoolClient } from 'pg';
import { LoginError } from '../auth/primitives.ts';
import type { AuthenticatedSession } from '../auth/service.ts';
import { validId } from '../vouchers/purchase-primitives.ts';
import { amount, maximumRegistration, type PackageKind, type Rates } from './rules.ts';
export type PackageCommissionView = { packageId: string; code: string; name: string; kind: PackageKind; configId: string | null; version: number | null; rates: Rates; maximumIdr: string | null };
const fields = Array.from({ length: 10 }, (_, i) => `hg_gen_${i + 1}_idr`);
export type ConfigurationRow = { id: string; version: number; hs_first5_idr?: string | null; hs_6plus_idr?: string | null; hs_idr?: string | null; hsu_idr: string | null } & Record<string, string | number | null | undefined>;
export function ratesFrom(row: ConfigurationRow | undefined, kind: PackageKind): Rates {
  const zero = kind === 'RO' ? '0' : null;
  return { hsFirst5: row?.hs_first5_idr ?? null, hs6plus: row?.hs_6plus_idr ?? null, hsRo: row?.hs_idr ?? zero,
    hg: fields.map(field => row?.[field] as string | null ?? zero), hsu: row?.hsu_idr ?? zero };
}
export function configJson(alias: 'r' | 'o') {
  const columns = ['id', ...fields, 'hsu_idr', ...(alias === 'r' ? ['hs_first5_idr', 'hs_6plus_idr'] : ['hs_idr'])];
  return `CASE WHEN ${alias}.id IS NULL THEN NULL ELSE jsonb_build_object('version',${alias}.version,${columns.map(column => `'${column}',${alias}.${column}::text`).join(',')}) END`;
}
export async function readCommissionConfigs(db: PoolClient): Promise<PackageCommissionView[]> {
  const packages = (await db.query<{ id: string; code: string; name: string; kind: PackageKind }>('SELECT id,code,name,kind FROM packages ORDER BY id DESC LIMIT 100')).rows;
  const rows = (await db.query<{ package_id: string; kind: PackageKind; config: ConfigurationRow | null }>(`SELECT p.id AS package_id,p.kind,
    CASE WHEN p.kind='REGISTRATION' THEN ${configJson('r')} ELSE ${configJson('o')} END AS config
    FROM (SELECT id,kind FROM packages ORDER BY id DESC LIMIT 100) p
    LEFT JOIN LATERAL (SELECT * FROM registration_commission_configs WHERE package_id=p.id ORDER BY version DESC LIMIT 1) r ON p.kind='REGISTRATION'
    LEFT JOIN LATERAL (SELECT * FROM ro_commission_configs WHERE package_id=p.id ORDER BY version DESC LIMIT 1) o ON p.kind='RO'`)).rows;
  return packages.map(p => {
    const config = rows.find(row => row.package_id === p.id)?.config ?? undefined, rates = ratesFrom(config, p.kind);
    let maximumIdr: string | null = null;
    if (p.kind === 'REGISTRATION' && config && [...rates.hg, rates.hsFirst5, rates.hs6plus, rates.hsu].every(v => v !== null)) maximumIdr = maximumRegistration(rates);
    return { packageId: p.id, code: p.code, name: p.name, kind: p.kind, configId: config?.id ?? null, version: config?.version ?? null, rates, maximumIdr };
  });
}
export async function configureCommissions(db: PoolClient, actor: AuthenticatedSession, input: Record<string, unknown>) {
  if (actor.role !== 'Superadmin' || !actor.freshMfa) throw new LoginError('FORBIDDEN');
  if (Object.keys(input).sort().join(',') !== ['action', 'packageId', 'expectedVersion', 'rates', 'reason'].sort().join(',')
    || !validId(input.packageId) || typeof input.reason !== 'string' || !input.reason.trim() || Buffer.byteLength(input.reason) > 1000 || input.reason.includes('\0')
    || (input.expectedVersion !== null && (!Number.isSafeInteger(input.expectedVersion) || Number(input.expectedVersion) < 1))
    || typeof input.rates !== 'object' || input.rates === null || Array.isArray(input.rates)) throw new LoginError('INVALID_INPUT');
  const pkg = (await db.query<{ kind: PackageKind }>('SELECT kind FROM packages WHERE id=$1 FOR UPDATE', [input.packageId])).rows[0];
  if (!pkg) throw new LoginError('INVALID_INPUT');
  const rates = input.rates as Record<string, unknown>;
  const keys = pkg.kind === 'RO' ? ['hsRo', 'hg', 'hsu'] : ['hsFirst5', 'hs6plus', 'hg', 'hsu'];
  if (Object.keys(rates).sort().join(',') !== keys.sort().join(',') || !Array.isArray(rates.hg) || rates.hg.length !== 10) throw new LoginError('INVALID_INPUT');
  const values = [...(pkg.kind === 'RO' ? [rates.hsRo] : [rates.hsFirst5, rates.hs6plus]), ...rates.hg, rates.hsu];
  // Registration NULL explicitly retains undecided fields; RO always has 12 integers, initially zero.
  try { for (const value of values) { if (value === null && pkg.kind === 'REGISTRATION') continue; amount(value); } }
  catch { throw new LoginError('INVALID_INPUT'); }
  const table = pkg.kind === 'RO' ? 'ro_commission_configs' : 'registration_commission_configs';
  const head = (await db.query<{ version: number }>(`SELECT version FROM ${table} WHERE package_id=$1 ORDER BY version DESC LIMIT 1`, [input.packageId])).rows[0];
  if ((head?.version ?? null) !== input.expectedVersion) throw new LoginError('INVALID_INPUT');
  const columns = [...(pkg.kind === 'RO' ? ['hs_idr'] : ['hs_first5_idr', 'hs_6plus_idr']), ...fields, 'hsu_idr'];
  const config = (await db.query<{ id: string; version: number }>(`INSERT INTO ${table}(package_id,version,${columns.join(',')},created_at)
    VALUES($1,$2,${values.map((_, index) => `$${index + 3}`).join(',')},clock_timestamp()) RETURNING id,version`, [input.packageId, (head?.version ?? 0) + 1, ...values])).rows[0];
  await db.query(`INSERT INTO commission_config_audit(${pkg.kind === 'RO' ? 'ro_config_id' : 'registration_config_id'},actor_member_id,reason) VALUES($1,$2,$3)`, [config.id, actor.memberId, input.reason]);
  return config;
}
/** Indexed, bounded history: this is allocation history, never a spendable/payout balance. */
export async function readCommissionHistory(db: PoolClient, memberId?: string) {
  const recent = (await db.query<{ id: string; order_id: string; commission_kind: string; generation: number | null; amount_idr: string; created_at: string }>(`SELECT id,order_id,commission_kind,generation,amount_idr,created_at::text
    FROM commission_allocations ${memberId === undefined ? '' : 'WHERE beneficiary_member_id=$1'} ORDER BY id DESC LIMIT 20`, memberId === undefined ? [] : [memberId])).rows;
  const recentTotalIdr = recent.reduce((sum, row) => sum + BigInt(row.amount_idr), BigInt(0)).toString();
  const closing = memberId === undefined ? null : (await db.query<{ valid_closings: string }>('SELECT valid_closings FROM member_closing_totals WHERE member_id=$1', [memberId])).rows[0] ?? null;
  return { recent, recentTotalIdr, validClosings: closing?.valid_closings ?? '0', qualified: BigInt(closing?.valid_closings ?? '0') >= BigInt(5) };
}
