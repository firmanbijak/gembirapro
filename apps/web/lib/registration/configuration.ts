import type { Pool, PoolClient } from "pg";
import type { createLoginService } from "../auth/service.ts";
import { validId } from "../vouchers/purchase-primitives.ts";
import { FlowError, type FlowTrust } from "./flow.ts";

type Auth=Pick<ReturnType<typeof createLoginService>,'withSession'>;
export async function readPublishedRegistrationDocument(pool:Pick<Pool,'query'>){
  return (await pool.query<{id:string;title:string;version:string;body:string;privacy_title:string;privacy_version:string;privacy_body:string;published_at:Date}>(
    `SELECT d.* FROM registration_consent_documents d WHERE d.status='Published'
     ORDER BY (d.id=(SELECT consent_document_id FROM registration_settings ORDER BY id DESC LIMIT 1)) DESC NULLS LAST,d.id DESC LIMIT 1`)).rows[0]??null;
}
const reason=(value:unknown,max=1000):value is string=>typeof value==='string'&&!!value.trim()&&Buffer.byteLength(value)<=max&&!value.includes('\0');
export function createRegistrationConfiguration(pool:Pool,auth:Auth){
  async function audit(db:PoolClient,actor:string,column:'document_id'|'settings_id'|'mapping_id',id:string,why:string){
    if(column==='document_id'){
      await db.query(`INSERT INTO registration_configuration_audit(actor_member_id,document_id,reason,document_snapshot)
        SELECT $1,d.id,$3,to_jsonb(d) FROM registration_consent_documents d WHERE d.id=$2`,[actor,id,why]);
    }else await db.query(`INSERT INTO registration_configuration_audit(actor_member_id,${column},reason) VALUES($1,$2,$3)`,[actor,id,why]);
  }
  return {
    async read(cookie:string|null){
      return auth.withSession(cookie,async(db,actor)=>{
        if(actor.role!=='Superadmin'||!actor.freshMfa)throw new FlowError('FORBIDDEN');
        const documents=(await db.query('SELECT id,title,version,body,privacy_title,privacy_version,privacy_body,source_ref,status,published_at,published_by FROM registration_consent_documents ORDER BY id DESC LIMIT 100')).rows;
        const settings=(await db.query(`SELECT s.*,m.member_code AS default_sponsor_code FROM registration_settings s
          LEFT JOIN members m ON m.id=s.default_sponsor_id ORDER BY s.id DESC LIMIT 1`)).rows[0]??null;
        const packages=(await db.query("SELECT id,code,name FROM packages WHERE kind='REGISTRATION' ORDER BY code")).rows;
        const groups=(await db.query('SELECT id,code,version,value_group_ref FROM voucher_purchase_groups ORDER BY id DESC LIMIT 500')).rows;
        const mappings=(await db.query(`SELECT DISTINCT ON(m.package_id,m.value_group_ref) m.*,p.code AS package_code
          FROM registration_package_groups m JOIN packages p ON p.id=m.package_id ORDER BY m.package_id,m.value_group_ref,m.id DESC`)).rows;
        return {documents,settings,packages,groups,mappings};
      });
    },
    async write(cookie:string|null,value:Record<string,unknown>){
      return auth.withSession(cookie,async(db,actor)=>{
        if(actor.role!=='Superadmin'||!actor.freshMfa)throw new FlowError('FORBIDDEN');
        if(!reason(value.reason))throw new FlowError('INVALID_INPUT');
        if(value.kind==='consent'){
          if(!reason(value.title,200)||!reason(value.privacyTitle,200)||!reason(value.version,100)||!reason(value.body,65536)
            ||!reason(value.privacyVersion,100)||!reason(value.privacyBody,65536)||!['Draft','Published'].includes(String(value.status))
            ||typeof value.sourceRef!=='string'||Buffer.byteLength(value.sourceRef)>1000||value.sourceRef.includes('\0')
            ||(value.status==='Published'&&(!reason(value.sourceRef)||value.approved!==true)))throw new FlowError('INVALID_INPUT');
          if(value.status==='Published'){
            await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[`registration-privacy-version:${value.privacyVersion}`]);
            const conflict=await db.query(`SELECT id FROM registration_consent_documents WHERE status='Published' AND privacy_version=$1
              AND (privacy_body<>$2 OR privacy_title<>$3) LIMIT 1`,[value.privacyVersion,value.privacyBody,value.privacyTitle]);
            if(conflict.rowCount)throw new FlowError('INVALID_INPUT');
          }
          const values=[value.version,value.body,value.privacyVersion,value.privacyBody,value.sourceRef,
            actor.memberId,value.title,value.privacyTitle,value.status,value.status==='Published'?actor.memberId:null];
          let row:{id:string}|undefined;
          if(value.documentId!==undefined){
            if(!validId(value.documentId))throw new FlowError('INVALID_INPUT');
            row=(await db.query(`UPDATE registration_consent_documents SET body=$1,privacy_version=$2,privacy_body=$3,
              source_ref=$4,title=$5,privacy_title=$6,status=$7,published_by=$8
              WHERE id=$9 AND version=$10 AND status='Draft' RETURNING id`,[value.body,value.privacyVersion,value.privacyBody,value.sourceRef,
              value.title,value.privacyTitle,value.status,value.status==='Published'?actor.memberId:null,value.documentId,value.version])).rows[0];
          }else row=(await db.query(`INSERT INTO registration_consent_documents(version,body,privacy_version,privacy_body,source_ref,created_by,title,privacy_title,status,published_by)
            VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT(version) DO NOTHING RETURNING id`,values)).rows[0];
          if(!row)throw new FlowError('INVALID_INPUT');
          await audit(db,actor.memberId,'document_id',row.id,value.reason);return {id:row.id};
        }
        if(value.kind==='settings'){
          if(!validId(value.documentId)||typeof value.enabled!=='boolean'||typeof value.defaultSponsorCode!=='string'
            ||(value.paymentRule!==undefined&&value.paymentRule!=='PAID_VC_PACKAGE'))throw new FlowError('INVALID_INPUT');
          await db.query("SELECT pg_advisory_xact_lock(hashtextextended('registration-policy',0))");
          if(!(await db.query("SELECT id FROM registration_consent_documents WHERE id=$1 AND status='Published' FOR SHARE",[value.documentId])).rowCount)throw new FlowError('INVALID_INPUT');
          const sponsor=value.defaultSponsorCode? (await db.query("SELECT id FROM members WHERE member_code=$1 AND status='Aktif' FOR SHARE",[value.defaultSponsorCode.toUpperCase()])).rows[0]:null;
          if(value.defaultSponsorCode&&!sponsor)throw new FlowError('SPONSOR_UNAVAILABLE');
          const row=(await db.query(`INSERT INTO registration_settings(consent_document_id,default_sponsor_id,payment_rule,enabled,configured_by,reason)
            VALUES($1,$2,'PAID_VC_PACKAGE',$3,$4,$5) RETURNING id`,[value.documentId,sponsor?.id??null,value.enabled,actor.memberId,value.reason])).rows[0];
          await audit(db,actor.memberId,'settings_id',row.id,value.reason);return {id:row.id};
        }
        if(value.kind==='mapping'){
          if(!validId(value.packageId)||!validId(value.groupId)||typeof value.enabled!=='boolean')throw new FlowError('INVALID_INPUT');
          const packageRow=await db.query("SELECT id FROM packages WHERE id=$1 AND kind='REGISTRATION' FOR SHARE",[value.packageId]);
          const group=(await db.query('SELECT value_group_ref FROM voucher_purchase_groups WHERE id=$1',[value.groupId])).rows[0];
          if(!packageRow.rowCount||!group)throw new FlowError('INVALID_INPUT');
          await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[`registration-mapping:${value.packageId}:${group.value_group_ref}`]);
          const row=(await db.query(`INSERT INTO registration_package_groups(package_id,purchase_group_id,value_group_ref,enabled,configured_by,reason)
            VALUES($1,$2,$3,$4,$5,$6) RETURNING id`,[value.packageId,value.groupId,group.value_group_ref,value.enabled,actor.memberId,value.reason])).rows[0];
          await audit(db,actor.memberId,'mapping_id',row.id,value.reason);return {id:row.id};
        }
        throw new FlowError('INVALID_INPUT');
      });
    },
  };
}

export async function loadRegistrationTrust(pool:Pool):Promise<FlowTrust|undefined>{
  const current=(await pool.query<{id:string;version:string;body:string;privacy_version:string;privacy_body:string;status:string;payment_rule:string;default_sponsor_id:string|null;enabled:boolean}>(
    `SELECT s.id,s.payment_rule,s.default_sponsor_id,s.enabled,d.version,d.body,d.privacy_version,d.privacy_body,d.status FROM registration_settings s
     JOIN registration_consent_documents d ON d.id=s.consent_document_id ORDER BY s.id DESC LIMIT 1`)).rows[0];
  if(!current?.enabled||current.status!=='Published'||current.payment_rule!=='PAID_VC_PACKAGE')return undefined;
  async function policy(db:PoolClient){
    await db.query("SELECT pg_advisory_xact_lock_shared(hashtextextended('registration-policy',0))");
    const head=(await db.query('SELECT id FROM registration_settings ORDER BY id DESC LIMIT 1')).rows[0];
    if(head?.id!==current!.id)throw new FlowError('STALE_FLOW');
  }
  return {
    consent:{version:current.version,text:current.body,privacyVersion:current.privacy_version,privacyText:current.privacy_body},
    async packagesForVoucher(db,voucherId){
      return (await db.query<{code:string;name:string}>(`SELECT p.code,p.name FROM packages p
        JOIN (SELECT DISTINCT ON(package_id,value_group_ref) * FROM registration_package_groups
          ORDER BY package_id,value_group_ref,id DESC) m ON m.package_id=p.id AND m.enabled
        JOIN voucher_purchase_issuances i ON i.voucher_id=$1 JOIN voucher_purchase_details d ON d.order_id=i.order_id
        JOIN voucher_purchase_groups g ON g.id=d.group_id AND g.value_group_ref=m.value_group_ref
        WHERE p.kind='REGISTRATION' AND p.is_active
          AND (g.pin_type_version IS NULL OR EXISTS(
            SELECT 1 FROM package_specs s WHERE s.package_id=p.id AND s.value_idr=g.pin_value_idr
              AND s.version=(SELECT max(version) FROM package_specs WHERE package_id=p.id)))
        ORDER BY p.code`,[voucherId])).rows;
    },
    async defaultSponsor(db){
      await policy(db);
      const row=current.default_sponsor_id?(await db.query("SELECT member_code FROM members WHERE id=$1 AND status='Aktif' FOR SHARE",[current.default_sponsor_id])).rows[0]:null;
      if(!row)throw new FlowError('SPONSOR_UNAVAILABLE');return row.member_code;
    },
    async assertPackageAndPayment(db,input){
      await policy(db);
      const receipt=(await db.query<{value_group_ref:string;package_id:string}>(`SELECT g.value_group_ref,pkg.id AS package_id
        FROM voucher_purchase_issuances i JOIN voucher_purchase_details d ON d.order_id=i.order_id
        JOIN voucher_purchase_groups g ON g.id=d.group_id JOIN payments p ON p.id=i.payment_id AND p.order_id=i.order_id
        JOIN orders o ON o.id=i.order_id JOIN vouchers v ON v.id=i.voucher_id
        JOIN voucher_ownerships w ON w.voucher_id=v.id
        JOIN packages pkg ON pkg.code=$2 AND pkg.kind='REGISTRATION' AND pkg.is_active
        WHERE i.voucher_id=$1 AND w.owner_member_id=$3 AND p.currency='IDR' AND p.amount_idr=g.payable_total_idr
          AND p.verified_at IS NOT NULL AND o.status='paid' AND v.payment_confirmed_at IS NOT NULL AND v.blocked_at IS NULL
          AND EXISTS(SELECT 1 FROM payment_events e WHERE e.payment_id=p.id AND e.provider=p.provider)`,[input.voucherId,input.packageCode,input.ownerId])).rows[0];
      if(!receipt)throw new FlowError('FORBIDDEN');
      await db.query('SELECT pg_advisory_xact_lock_shared(hashtextextended($1,0))',[`registration-mapping:${receipt.package_id}:${receipt.value_group_ref}`]);
      const mapping=(await db.query(`SELECT enabled FROM registration_package_groups WHERE package_id=$1 AND value_group_ref=$2 ORDER BY id DESC LIMIT 1`,[receipt.package_id,receipt.value_group_ref])).rows[0];
      if(!mapping?.enabled)throw new FlowError('FORBIDDEN');
      const compatible=(await db.query(`SELECT 1 FROM voucher_purchase_issuances i
        JOIN voucher_purchase_details d ON d.order_id=i.order_id
        JOIN voucher_purchase_groups g ON g.id=d.group_id
        JOIN package_specs s ON s.package_id=$2 AND s.value_idr=g.pin_value_idr
          AND s.version=(SELECT max(version) FROM package_specs WHERE package_id=$2)
        WHERE i.voucher_id=$1 AND g.pin_type_version IS NOT NULL`,[input.voucherId,receipt.package_id])).rowCount;
      const typed=(await db.query(`SELECT 1 FROM voucher_purchase_issuances i JOIN voucher_purchase_details d ON d.order_id=i.order_id
        JOIN voucher_purchase_groups g ON g.id=d.group_id WHERE i.voucher_id=$1 AND g.pin_type_version IS NOT NULL`,[input.voucherId])).rowCount;
      if(typed&&!compatible)throw new FlowError('FORBIDDEN');
      // The verified company payment is consumed as a product entitlement under
      // the explicitly published rule. No new payment or charge is created here.
    },
  };
}
