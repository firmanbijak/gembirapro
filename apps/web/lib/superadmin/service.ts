import { readCommissionPlans, activateCommissionPlan } from '../commissions/plan-management.ts';
import { configureCommissions, readCommissionConfigs, readCommissionHistory } from '../commissions/management.ts';
import type { Pool,PoolClient } from 'pg';
import type { createLoginService,AuthenticatedSession } from '../auth/service.ts';
import { LoginError } from '../auth/primitives.ts';
import { ManualPaymentError } from '../payments/private-data.ts';
import type { createVoucherPurchaseService } from '../vouchers/purchases.ts';
import type { createRegistrationConfiguration } from '../registration/configuration.ts';
import type { createVerificationService } from '../verification/service.ts';
import { validId } from '../vouchers/purchase-primitives.ts';
type Auth=Pick<ReturnType<typeof createLoginService>,'withSession'>;
function admin(actor:AuthenticatedSession){if(actor.role!=='Superadmin'||!actor.freshMfa)throw new LoginError('FORBIDDEN');}
function text(value:unknown,max=1000):value is string{return typeof value==='string'&&!!value.trim()&&Buffer.byteLength(value)<=max&&!value.includes('\0');}
function shape(value:Record<string,unknown>,keys:string[]){if(Object.keys(value).sort().join(',')!==keys.sort().join(','))throw new LoginError('INVALID_INPUT');}
export type OperationsDependencies={pool:Pool;auth:Auth;purchases:Pick<ReturnType<typeof createVoucherPurchaseService>,'configureGroup'>;configuration:Pick<ReturnType<typeof createRegistrationConfiguration>,'write'>;verification:Pick<ReturnType<typeof createVerificationService>,'decideManualWithSession'>};
export function createSuperadminOperations(options:OperationsDependencies){
 const {auth}=options;
 async function audit(db:PoolClient,actor:string,type:string,id:string,action:string,before:unknown,after:unknown,reason:unknown){
   await db.query(`INSERT INTO superadmin_operations_audit(actor_member_id,entity_type,entity_id,action,before_snapshot,after_snapshot,reason)
     VALUES($1,$2,$3,$4,$5,$6,$7)`,[actor,type,id,action,before,after,reason]);
 }
 async function pinAudit(db:PoolClient,actor:string,type:'PIN_TYPE'|'PACKAGE_SPEC'|'RO_COMPATIBILITY',ref:string,after:unknown,reason:unknown){
   await db.query(`INSERT INTO pin_configuration_audit(actor_member_id,entity_type,entity_ref,after_snapshot,reason)
     VALUES($1,$2,$3,$4,$5)`,[actor,type,ref,after,reason]);
 }
 return {
  async read(cookie:string|null,memberCode=''){
   if(memberCode&&!/^HP[0-9]{3,19}$/i.test(memberCode))throw new LoginError('INVALID_INPUT');
   return auth.withSession(cookie,async(db,actor)=>{
    admin(actor);
    const membersSummary=(await db.query<{total:string;active:string}>("SELECT count(*)::text AS total,count(*) FILTER(WHERE status='Aktif')::text AS active FROM members")).rows[0];
    const voucherSummary=(await db.query<{total:string;available:string;redeemed:string}>(`SELECT count(*)::text AS total,
      count(*) FILTER(WHERE r.voucher_id IS NOT NULL OR ro.voucher_id IS NOT NULL)::text AS redeemed,
      count(*) FILTER(WHERE r.voucher_id IS NULL AND ro.voucher_id IS NULL AND v.payment_confirmed_at IS NOT NULL AND v.blocked_at IS NULL AND w.voucher_id IS NOT NULL)::text AS available
      FROM vouchers v LEFT JOIN voucher_redemptions r ON r.voucher_id=v.id LEFT JOIN ro_pin_redemptions ro ON ro.voucher_id=v.id LEFT JOIN voucher_ownerships w ON w.voucher_id=v.id`)).rows[0];
    const orderSummary=(await db.query<{total:string;verification:string;shipping:string}>(`SELECT (SELECT count(*)::text FROM orders) AS total,
      (SELECT count(*)::text FROM manual_vc_orders WHERE status='WAITING_VERIFICATION') AS verification,
      (SELECT count(*)::text FROM order_shipments WHERE status<>'Selesai') AS shipping`)).rows[0];
    const members=(await db.query<{id:string;member_code:string;status:string;sponsor_code:string|null;created_at:string}>(`SELECT m.id,m.member_code,m.status,s.member_code AS sponsor_code,m.created_at::text
      FROM members m LEFT JOIN members s ON s.id=m.sponsor_id WHERE ($1='' OR m.member_code=$1) ORDER BY m.id DESC LIMIT 25`,[memberCode.toUpperCase()])).rows;
    const packages=(await db.query<{id:string;kind:string;code:string;name:string;is_active:boolean}>('SELECT id,kind,code,name,is_active FROM packages ORDER BY id DESC LIMIT 100')).rows;
    const pinTypes=(await db.query<{code:string;version:number;name:string;value_idr:string;enabled:boolean}>(`SELECT DISTINCT ON(code) code,version,name,value_idr,enabled FROM pin_types ORDER BY code,version DESC LIMIT 100`)).rows;
    const packageSpecs=(await db.query<{package_id:string;version:number;sku_ref:string;contents:string;value_idr:string;product_type:string}>(`SELECT DISTINCT ON(package_id) package_id,version,sku_ref,contents,value_idr,product_type FROM package_specs ORDER BY package_id,version DESC LIMIT 100`)).rows;
    const roLinks=(await db.query<{id:string;pin_type_code:string;package_id:string;enabled:boolean}>(`SELECT DISTINCT ON(pin_type_code,package_id) id,pin_type_code,package_id,enabled FROM ro_pin_package_links ORDER BY pin_type_code,package_id,id DESC LIMIT 100`)).rows;
    const groups=(await db.query<{id:string;code:string;version:number;buyer_role:string;value_group_ref:string;minimum_vouchers:number;voucher_quantity:number;gross_total_idr:string;rebate_idr:string;enabled:boolean}>(`SELECT * FROM (SELECT DISTINCT ON(code,buyer_role) id,code,version,buyer_role,value_group_ref,minimum_vouchers,voucher_quantity,gross_total_idr,rebate_idr,enabled
      FROM voucher_purchase_groups ORDER BY code,buyer_role,version DESC) g ORDER BY id DESC LIMIT 100`)).rows;
    const mappings=(await db.query<{id:string;package_id:string;value_group_ref:string;enabled:boolean}>(`SELECT DISTINCT ON(package_id,value_group_ref) id,package_id,value_group_ref,enabled FROM registration_package_groups ORDER BY package_id,value_group_ref,id DESC LIMIT 100`)).rows;
    const orders=(await db.query<{id:string;member_code:string;kind:string;status:string;payment_status:string|null;amount_idr:string|null;created_at:string}>(`SELECT o.id,m.member_code,o.kind,o.status,v.status AS payment_status,g.payable_total_idr AS amount_idr,o.created_at::text
      FROM orders o JOIN members m ON m.id=o.member_id LEFT JOIN manual_vc_orders v ON v.order_id=o.id
      LEFT JOIN voucher_purchase_details d ON d.order_id=o.id LEFT JOIN voucher_purchase_groups g ON g.id=d.group_id
      WHERE o.id IN ((SELECT order_id FROM manual_vc_orders WHERE status='WAITING_VERIFICATION' ORDER BY order_id LIMIT 25) UNION (SELECT id FROM orders ORDER BY id DESC LIMIT 25))
      ORDER BY (v.status='WAITING_VERIFICATION') DESC NULLS LAST,o.id DESC LIMIT 25`)).rows;
    const shipments=(await db.query<{order_id:string;recipient_name:string;recipient_phone:string;recipient_address_snapshot:string;status:string;courier:string|null;tracking_number:string|null;package_name:string}>(`SELECT s.order_id,s.recipient_name,s.recipient_phone,s.recipient_address_snapshot,s.status,s.courier,s.tracking_number,coalesce(s.package_name_snapshot,p.name) AS package_name
      FROM order_shipments s JOIN packages p ON p.id=s.package_id WHERE s.status<>'Selesai' ORDER BY s.order_id LIMIT 25`)).rows;
    const manual=(await db.query<{id:string;channel:string;reason:string;evidence_ref:string;status:string;expires_at:string}>(`SELECT r.id,r.channel,r.reason,r.evidence_ref,r.status,p.expires_at::text
      FROM manual_verification_requests r JOIN verification_processes p ON p.id=r.process_id
      WHERE r.status='Pending' AND p.expires_at>clock_timestamp() AND NOT EXISTS(SELECT 1 FROM registration_verifications used WHERE used.process_id=p.id) AND coalesce(to_jsonb(p)->>'purpose','registration')='registration'
      ORDER BY r.created_at LIMIT 25`)).rows;
    const activity=(await db.query<{event:string;actor:string|null;occurred_at:string}>(`SELECT event,actor,occurred_at::text FROM (
      (SELECT event,actor_member_id::text AS actor,recorded_at AS occurred_at FROM manual_vc_audit ORDER BY id DESC LIMIT 15)
      UNION ALL (SELECT event,actor_member_id::text,occurred_at FROM verification_audit ORDER BY id DESC LIMIT 15)
      UNION ALL (SELECT action,actor_member_id::text,occurred_at FROM superadmin_operations_audit ORDER BY id DESC LIMIT 15)
      UNION ALL (SELECT entity_type,actor_member_id::text,occurred_at FROM pin_configuration_audit ORDER BY id DESC LIMIT 15)
      UNION ALL (SELECT 'Pengiriman: '||to_status,changed_by_ref,changed_at FROM shipment_status_history ORDER BY id DESC LIMIT 15)
      ) a ORDER BY occurred_at DESC LIMIT 20`)).rows;
    return {memberCode:(await db.query<{member_code:string}>('SELECT member_code FROM members WHERE id=$1',[actor.memberId])).rows[0].member_code,
      membersSummary,voucherSummary,orderSummary,members,packages,pinTypes,packageSpecs,roLinks,groups,mappings,orders,shipments,manual,activity,commissionPlans:await readCommissionPlans(db),commissionConfigs:await readCommissionConfigs(db),commissions:await readCommissionHistory(db)};
   });
  },
  async write(cookie:string|null,value:Record<string,unknown>){
   if(value.action==='group'){
    shape(value,['action','code','buyerRole','valueGroupRef','minimumVouchers','voucherQuantity','grossTotalIdr','rebateIdr','enabled','reason']);
    const {action:_,...input}=value;void _;
    return options.purchases.configureGroup(cookie,input as Parameters<typeof options.purchases.configureGroup>[1]);
   }
   if(value.action==='mapping'){
    shape(value,['action','packageId','groupId','enabled','reason']);
    return options.configuration.write(cookie,{kind:'mapping',packageId:value.packageId,groupId:value.groupId,enabled:value.enabled,reason:value.reason});
   }
   if(value.action==='manual'){
    shape(value,['action','requestId','decision','reason','evidenceRef']);
    return options.verification.decideManualWithSession(auth,cookie,{requestId:value.requestId,decision:value.decision,reason:value.reason,evidenceRef:value.evidenceRef} as Parameters<typeof options.verification.decideManualWithSession>[2]);
   }
   return auth.withSession(cookie,async(db,actor)=>{
    admin(actor);if(value.action==='commissionPlanActivate')return activateCommissionPlan(db,actor,value);if(value.action==='commissionConfig')return configureCommissions(db,actor,value);if(value.action!=='package'&&!text(value.reason))throw new LoginError('INVALID_INPUT');
    if(value.action==='pinType'){
     shape(value,['action','code','name','valueIdr','enabled','reason']);
     if(!text(value.code,100)||!text(value.name,200)||typeof value.valueIdr!=='string'||!validId(value.valueIdr)
       ||typeof value.enabled!=='boolean')throw new LoginError('INVALID_INPUT');
     await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[`pin-type:${value.code}`]);
     const row=(await db.query<{code:string;version:number}>(`INSERT INTO pin_types(code,version,name,value_idr,enabled,configured_by)
       VALUES($1,(SELECT coalesce(max(version),0)+1 FROM pin_types WHERE code=$1),$2,$3,$4,$5) RETURNING code,version`,
       [value.code,value.name,value.valueIdr,value.enabled,actor.memberId])).rows[0];
     await pinAudit(db,actor.memberId,'PIN_TYPE',row.code,row,value.reason);return row;
    }
    if(value.action==='packageSpec'){
     shape(value,['action','packageId','skuRef','contents','valueIdr','productType','reason']);
     if(!validId(value.packageId)||!text(value.skuRef,200)||!text(value.contents,4000)
       ||typeof value.valueIdr!=='string'||!validId(value.valueIdr)
       ||!['PHYSICAL','DIGITAL'].includes(String(value.productType)))throw new LoginError('INVALID_INPUT');
     if(!(await db.query('SELECT id FROM packages WHERE id=$1 FOR UPDATE',[value.packageId])).rowCount)throw new LoginError('INVALID_INPUT');
     const row=(await db.query<{package_id:string;version:number}>(`INSERT INTO package_specs(package_id,version,sku_ref,contents,value_idr,product_type,configured_by)
       VALUES($1,(SELECT coalesce(max(version),0)+1 FROM package_specs WHERE package_id=$1),$2,$3,$4,$5,$6) RETURNING package_id,version`,
       [value.packageId,value.skuRef,value.contents,value.valueIdr,value.productType,actor.memberId])).rows[0];
     await pinAudit(db,actor.memberId,'PACKAGE_SPEC',row.package_id,row,value.reason);return row;
    }
    if(value.action==='roPinPackage'){
     shape(value,['action','pinTypeCode','packageId','enabled','reason']);
     if(!text(value.pinTypeCode,100)||!validId(value.packageId)||typeof value.enabled!=='boolean')throw new LoginError('INVALID_INPUT');
     const type=(await db.query<{version:number;value_idr:string;enabled:boolean}>(`SELECT version,value_idr,enabled FROM pin_types WHERE code=$1 ORDER BY version DESC LIMIT 1`,[value.pinTypeCode])).rows[0];
     const pkg=(await db.query<{kind:string;value_idr:string}>(`SELECT p.kind,s.value_idr FROM packages p
       JOIN LATERAL(SELECT value_idr FROM package_specs WHERE package_id=p.id ORDER BY version DESC LIMIT 1)s ON true
       WHERE p.id=$1 FOR SHARE OF p`,[value.packageId])).rows[0];
     if(!type||!pkg||pkg.kind!=='RO'||pkg.value_idr!==type.value_idr||!type.enabled)throw new LoginError('INVALID_INPUT');
     await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[`ro-pin-package:${value.pinTypeCode}:${value.packageId}`]);
     const row=(await db.query<{id:string}>(`INSERT INTO ro_pin_package_links(pin_type_code,pin_type_version,package_id,enabled,configured_by)
       VALUES($1,$2,$3,$4,$5) RETURNING id`,[value.pinTypeCode,type.version,value.packageId,value.enabled,actor.memberId])).rows[0];
     await pinAudit(db,actor.memberId,'RO_COMPATIBILITY',row.id,row,value.reason);return row;
    }
    if(value.action==='pinMapping'){
     shape(value,['action','pinTypeCode','packageId','enabled','reason']);
     if(!text(value.pinTypeCode,100)||!validId(value.packageId)||typeof value.enabled!=='boolean')throw new LoginError('INVALID_INPUT');
     const type=(await db.query<{value_idr:string;enabled:boolean}>(
       'SELECT value_idr,enabled FROM pin_types WHERE code=$1 ORDER BY version DESC LIMIT 1',[value.pinTypeCode])).rows[0];
     const pkg=(await db.query<{kind:string;value_idr:string}>(`SELECT p.kind,s.value_idr FROM packages p
       JOIN LATERAL(SELECT value_idr FROM package_specs WHERE package_id=p.id ORDER BY version DESC LIMIT 1)s ON true
       WHERE p.id=$1 FOR SHARE OF p`,[value.packageId])).rows[0];
     if(!type?.enabled||!pkg||pkg.kind!=='REGISTRATION'||pkg.value_idr!==type.value_idr)throw new LoginError('INVALID_INPUT');
     await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[`registration-mapping:${value.packageId}:${value.pinTypeCode}`]);
     const row=(await db.query<{id:string}>(`INSERT INTO registration_package_groups(package_id,purchase_group_id,value_group_ref,enabled,configured_by,reason)
       VALUES($1,NULL,$2,$3,$4,$5) RETURNING id`,[value.packageId,value.pinTypeCode,value.enabled,actor.memberId,value.reason])).rows[0];
     await db.query('INSERT INTO registration_configuration_audit(actor_member_id,mapping_id,reason) VALUES($1,$2,$3)',[actor.memberId,row.id,value.reason]);
     return row;
    }
    if(value.action==='memberStatus'){
     shape(value,['action','memberId','expectedStatus','status','reason']);
     const next:Record<string,string>={Aktif:'Suspend',Suspend:'Aktif'};
     if(!validId(value.memberId)||typeof value.expectedStatus!=='string'||typeof value.status!=='string'||next[value.expectedStatus]!==value.status)throw new LoginError('INVALID_INPUT');
     const memberId=value.memberId,expectedStatus=value.expectedStatus,status=value.status,reason=value.reason;
     const before=(await db.query<{status:string}>('SELECT status FROM members WHERE id=$1 FOR NO KEY UPDATE',[memberId])).rows[0];
     if(!before)throw new ManualPaymentError('NOT_FOUND');
     if(!['Aktif','Suspend'].includes(before.status)||before.status!==expectedStatus)throw new ManualPaymentError('CONFLICT');
     // Recheck expiry and MFA after waiting for an in-flight member transaction.
     return auth.withSession(cookie,async(verifiedDb,verifiedActor)=>{
      admin(verifiedActor);
      await verifiedDb.query('UPDATE members SET status=$2 WHERE id=$1',[memberId,status]);
      await audit(verifiedDb,verifiedActor.memberId,'MEMBER',memberId,'MEMBER_STATUS_CHANGED',before,{status},reason);
      return {id:memberId,status};
     },db);
    }
    if(value.action==='package'){
     shape(value,['action','id','kind','code','name','enabled',...('reason' in value?['reason']:[])]);
     if((value.id!==null&&!validId(value.id))||!['REGISTRATION','RO'].includes(String(value.kind))||!text(value.code,100)||!text(value.name,200)||typeof value.enabled!=='boolean')throw new LoginError('INVALID_INPUT');
     let before=null;let row;
     if(value.id===null){
      row=(await db.query<{id:string;kind:string;code:string;name:string;is_active:boolean}>(`INSERT INTO packages(kind,code,name,is_active) VALUES($1,$2,$3,$4) ON CONFLICT(kind,code) DO NOTHING RETURNING id,kind,code,name,is_active`,[value.kind,value.code,value.name,value.enabled])).rows[0];
     }else{
      before=(await db.query('SELECT id,kind,code,name,is_active FROM packages WHERE id=$1 FOR UPDATE',[value.id])).rows[0];
      if(!before||before.kind!==value.kind||before.code!==value.code)throw new LoginError('INVALID_INPUT');
      row=(await db.query<{id:string;kind:string;code:string;name:string;is_active:boolean}>('UPDATE packages SET name=$2,is_active=$3 WHERE id=$1 RETURNING id,kind,code,name,is_active',[value.id,value.name,value.enabled])).rows[0];
     }
     if(!row)throw new ManualPaymentError('CONFLICT');
     await audit(db,actor.memberId,'PACKAGE',row.id,before?'PACKAGE_UPDATED':'PACKAGE_CREATED',before,row,before?'Paket diperbarui melalui Superadmin':'Paket dibuat melalui Superadmin');return {id:row.id};
    }
    if(value.action==='shipment'){
     shape(value,['action','orderId','expectedStatus','status','courier','trackingNumber','reason']);
     const next:Record<string,string>={'Menunggu Proses':'Diproses','Diproses':'Dikirim','Dikirim':'Selesai'};
     if(!validId(value.orderId)||typeof value.expectedStatus!=='string'||next[value.expectedStatus]!==value.status
       ||typeof value.courier!=='string'||typeof value.trackingNumber!=='string'
       ||Buffer.byteLength(value.courier)>200||Buffer.byteLength(value.trackingNumber)>200||value.courier.includes('\0')||value.trackingNumber.includes('\0')
       ||(['Dikirim','Selesai'].includes(String(value.status))&&(!value.courier.trim()||!value.trackingNumber.trim())))throw new LoginError('INVALID_INPUT');
     const before=(await db.query<{status:string;courier:string|null;tracking_number:string|null}>('SELECT status,courier,tracking_number FROM order_shipments WHERE order_id=$1 FOR UPDATE',[value.orderId])).rows[0];
     if(!before)throw new ManualPaymentError('NOT_FOUND');
     if(before.status===value.status&&before.courier===(value.courier.trim()||null)&&before.tracking_number===(value.trackingNumber.trim()||null))return {replayed:true};
     if(before.status!==value.expectedStatus)throw new ManualPaymentError('CONFLICT');
     await db.query('UPDATE order_shipments SET status=$2,courier=$3,tracking_number=$4,changed_by_ref=$5 WHERE order_id=$1',[value.orderId,value.status,value.courier.trim()||null,value.trackingNumber.trim()||null,`superadmin:${actor.memberId}`]);
     await audit(db,actor.memberId,'SHIPMENT',value.orderId,'SHIPMENT_ADVANCED',before,{status:value.status,courier:value.courier.trim()||null,tracking_number:value.trackingNumber.trim()||null},value.reason);return {replayed:false};
    }
    // Sponsor correction, roles, deletion and transaction history are not granted here.
    throw new LoginError('INVALID_INPUT');
   });
  },
 };
}
export type OperationsView=Awaited<ReturnType<ReturnType<typeof createSuperadminOperations>['read']>>;
