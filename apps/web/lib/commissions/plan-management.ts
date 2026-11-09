import type { PoolClient } from 'pg';
import type { AuthenticatedSession } from '../auth/service.ts';
import { LoginError } from '../auth/primitives.ts';
import { ManualPaymentError } from '../payments/private-data.ts';
import { validId } from '../vouchers/purchase-primitives.ts';
import { configureCommissions, ratesFrom, type ConfigurationRow } from './management.ts';
import { validateRates, type PackageKind } from './rules.ts';

function admin(actor:AuthenticatedSession){if(actor.role!=='Superadmin'||!actor.freshMfa)throw new LoginError('FORBIDDEN');}
function shape(value:Record<string,unknown>,keys:string[]){if(Object.keys(value).sort().join(',')!==keys.sort().join(','))throw new LoginError('INVALID_INPUT');}
function version(value:unknown):value is number|null{return value===null||typeof value==='number'&&Number.isSafeInteger(value)&&value>0;}

export async function readCommissionPlans(db:PoolClient){
 const releases=(await db.query<{id:string;package_id:string;version:number;config_id:string;sku_ref:string;enabled:boolean;recorded_by:string;effective_at:string}>(`SELECT id,package_id,version,coalesce(registration_config_id,ro_config_id) AS config_id,sku_ref,enabled,recorded_by,effective_at::text
 FROM (SELECT DISTINCT ON(package_id) * FROM commission_plan_releases ORDER BY package_id,effective_at DESC,id DESC) r ORDER BY id DESC LIMIT 100`)).rows;
 const audit=(await db.query<{id:string;package_id:string;event:string;version:number;actor:string;at:string}>(`SELECT * FROM (
 (SELECT id::text,package_id,'PLAN_ACTIVATED' AS event,version,recorded_by::text AS actor,effective_at::text AS at
  FROM commission_plan_releases WHERE document_ref IS NULL ORDER BY id DESC LIMIT 20)
 UNION ALL (SELECT a.draft_id::text,d.package_id,'PLAN_APPROVED',d.version,a.approved_by::text,a.approved_at::text
  FROM commission_plan_approvals a JOIN commission_plan_drafts d ON d.id=a.draft_id ORDER BY a.approved_at DESC LIMIT 20)
 UNION ALL (SELECT id::text,package_id,'DRAFT_SAVED',version,recorded_by::text,recorded_at::text
  FROM commission_plan_drafts ORDER BY id DESC LIMIT 20)) log ORDER BY at DESC LIMIT 20`)).rows;
 return {releases,audit};
}
export type CommissionPlansView=Awaited<ReturnType<typeof readCommissionPlans>>;

/** One transaction: validate rates, append config + audit, then activate a release.
 * Product eligibility and commission rules remain in the existing sale engine.
 */
export async function activateCommissionPlan(db:PoolClient,actor:AuthenticatedSession,value:Record<string,unknown>){
 admin(actor);
 shape(value,['action','packageId','expectedConfigVersion','expectedReleaseVersion','rates']);
 if(!validId(value.packageId)||!version(value.expectedConfigVersion)||!version(value.expectedReleaseVersion))throw new LoginError('INVALID_INPUT');
 const pkg=(await db.query<{kind:PackageKind;is_active:boolean}>('SELECT kind,is_active FROM packages WHERE id=$1 FOR UPDATE',[value.packageId])).rows[0];
 if(!pkg?.is_active)throw new LoginError('INVALID_INPUT');
 const spec=(await db.query<{sku_ref:string;product_type:'PHYSICAL'|'DIGITAL'}>(
  'SELECT sku_ref,product_type FROM package_specs WHERE package_id=$1 ORDER BY version DESC LIMIT 1',[value.packageId])).rows[0];
 // Digital SKU eligibility is still undecided; this action cannot open it.
 if(!spec||spec.product_type!=='PHYSICAL')throw new LoginError('INVALID_INPUT');
 const head=(await db.query<{version:number}>('SELECT version FROM commission_plan_releases WHERE package_id=$1 ORDER BY version DESC LIMIT 1',[value.packageId])).rows[0];
 if((head?.version??null)!==value.expectedReleaseVersion)throw new ManualPaymentError('CONFLICT');
 const config=await configureCommissions(db,actor,{action:'commissionConfig',packageId:value.packageId,
  expectedVersion:value.expectedConfigVersion,rates:value.rates,reason:'Aktivasi plan oleh Superadmin'});
 const table=pkg.kind==='RO'?'ro_commission_configs':'registration_commission_configs';
 const row=(await db.query<ConfigurationRow>(`SELECT * FROM ${table} WHERE id=$1`,[config.id])).rows[0];
 try{validateRates(ratesFrom(row,pkg.kind),pkg.kind);}catch{throw new LoginError('INVALID_INPUT');}
 return (await db.query<{id:string;version:number;effective_at:string}>(`INSERT INTO commission_plan_releases
  (package_id,version,registration_config_id,ro_config_id,rule_version,sku_ref,product_type,enabled,recorded_by,reason)
  VALUES($1,$2,$3,$4,'PRD-v0.4-Q5',$5,$6,true,$7,$8) RETURNING id,version,effective_at::text`,
  [value.packageId,(head?.version??0)+1,pkg.kind==='REGISTRATION'?config.id:null,pkg.kind==='RO'?config.id:null,
   spec.sku_ref,spec.product_type,actor.memberId,'Aktivasi plan oleh Superadmin'])).rows[0];
}
