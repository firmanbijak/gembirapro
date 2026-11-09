import { createHash } from 'node:crypto';
import type { Pool } from 'pg';
import type { createLoginService } from '../auth/service.ts';
import { LoginError } from '../auth/primitives.ts';
import { requireSensitiveSession } from '../auth/sensitive-session.ts';
import { lockActiveMember } from '../member-api/status.ts';
import { formatAddress, type AddressDetails } from '../addresses/service.ts';
import { recognizePinRepeatOrderSale } from '../commissions/sales.ts';
import { validId } from './purchase-primitives.ts';

type Auth = Pick<ReturnType<typeof createLoginService>, 'withSession'>;
type Input = { pinId: string; packageCode: string; idempotencyKey: string };

/** Uses an owned, already paid PIN. Every write shares the session transaction. */
export function createPinRepeatOrder(pool: Pool, auth: Auth) {
  async function choices(cookie:string|null) {
    return auth.withSession(cookie,async(db,actor)=>{
      if(!['Member','Stokis','Master Stokis'].includes(actor.role)||!await lockActiveMember(db,actor.memberId))
        throw new LoginError('FORBIDDEN');
      const rows=(await db.query<{pin_id:string;pin_type_code:string;pin_type_name:string;pin_value_idr:string;package_code:string;package_name:string}>(`
        SELECT v.id AS pin_id,g.value_group_ref AS pin_type_code,t.name AS pin_type_name,
          g.pin_value_idr,p.code AS package_code,p.name AS package_name
        FROM voucher_ownerships w JOIN vouchers v ON v.id=w.voucher_id
        JOIN voucher_purchase_issuances i ON i.voucher_id=v.id
        JOIN voucher_purchase_details d ON d.order_id=i.order_id
        JOIN voucher_purchase_groups g ON g.id=d.group_id
        JOIN pin_types t ON t.code=g.value_group_ref AND t.version=g.pin_type_version
        JOIN packages p ON p.kind='RO' AND p.is_active
        JOIN LATERAL(SELECT value_idr,product_type FROM package_specs WHERE package_id=p.id ORDER BY version DESC LIMIT 1)s
          ON s.value_idr=g.pin_value_idr AND s.product_type='PHYSICAL'
        JOIN LATERAL(SELECT enabled FROM ro_pin_package_links WHERE pin_type_code=g.value_group_ref
          AND package_id=p.id ORDER BY id DESC LIMIT 1) l ON l.enabled
        WHERE w.owner_member_id=$1 AND v.payment_confirmed_at IS NOT NULL AND v.blocked_at IS NULL
          AND EXISTS(SELECT 1 FROM orders source JOIN payments pay ON pay.order_id=source.id
            WHERE source.id=i.order_id AND source.status='paid' AND pay.id=i.payment_id AND pay.verified_at IS NOT NULL)
          AND NOT EXISTS(SELECT 1 FROM voucher_redemptions r WHERE r.voucher_id=v.id)
          AND NOT EXISTS(SELECT 1 FROM ro_pin_redemptions r WHERE r.voucher_id=v.id)
        ORDER BY v.id,p.id LIMIT 100`,[actor.memberId])).rows;
      return {enabled:process.env.HEPIPRO_PIN_RO_ENABLED==='1',choices:rows.map(r=>({pinId:r.pin_id,
        pinTypeCode:r.pin_type_code,pinTypeName:r.pin_type_name,pinValueIdr:r.pin_value_idr,
        packageCode:r.package_code,packageName:r.package_name}))};
    });
  }
  async function usePin(cookie: string | null, input: Input) {
    if (!input || Object.keys(input).sort().join(',') !== 'idempotencyKey,packageCode,pinId'
      || !validId(input.pinId) || typeof input.packageCode !== 'string'
      || !/^[A-Za-z0-9._:-]{1,100}$/.test(input.packageCode)
      || typeof input.idempotencyKey !== 'string'
      || !/^[A-Za-z0-9._:-]{8,128}$/.test(input.idempotencyKey)) throw new LoginError('INVALID_INPUT');
    const key = createHash('sha256').update(input.idempotencyKey).digest();
    return auth.withSession(cookie, async (db, actor) => {
      requireSensitiveSession(actor);
      if (!['Member', 'Stokis', 'Master Stokis'].includes(actor.role)
        || !await lockActiveMember(db, actor.memberId)) throw new LoginError('FORBIDDEN');
      await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',
        [`pin-ro:${actor.memberId}:${key.toString('hex')}`]);
      const previous = (await db.query<{order_id:string;voucher_id:string;package_code:string}>(`
        SELECT r.order_id,r.voucher_id,p.code AS package_code FROM ro_pin_requests r
        JOIN packages p ON p.id=r.package_id WHERE r.member_id=$1 AND r.key_hash=$2`,
        [actor.memberId,key])).rows[0];
      if (previous) {
        if (previous.voucher_id!==input.pinId || previous.package_code!==input.packageCode)
          throw new LoginError('INVALID_INPUT');
        return {orderId:previous.order_id,replayed:true};
      }
      const pin = (await db.query<{id:string;owner_member_id:string;payment_id:string;pin_type_code:string;pin_type_version:number;pin_value_idr:string}>(`
        SELECT v.id,w.owner_member_id,i.payment_id,g.value_group_ref AS pin_type_code,
          g.pin_type_version,g.pin_value_idr FROM vouchers v
        JOIN voucher_ownerships w ON w.voucher_id=v.id
        JOIN voucher_purchase_issuances i ON i.voucher_id=v.id
        JOIN voucher_purchase_details d ON d.order_id=i.order_id
        JOIN voucher_purchase_groups g ON g.id=d.group_id
        JOIN orders source ON source.id=i.order_id AND source.status='paid'
        JOIN payments p ON p.id=i.payment_id AND p.order_id=i.order_id
          AND p.currency='IDR' AND p.amount_idr=g.payable_total_idr AND p.verified_at IS NOT NULL
        WHERE v.id=$1 AND v.payment_confirmed_at IS NOT NULL AND v.blocked_at IS NULL
          AND EXISTS(SELECT 1 FROM payment_events e WHERE e.payment_id=p.id AND e.provider=p.provider)
          AND NOT EXISTS(SELECT 1 FROM voucher_redemptions r WHERE r.voucher_id=v.id)
          AND NOT EXISTS(SELECT 1 FROM ro_pin_redemptions r WHERE r.voucher_id=v.id)
        FOR UPDATE OF v`,[input.pinId])).rows[0];
      if (!pin || pin.owner_member_id!==actor.memberId || pin.pin_type_version===null) throw new LoginError('FORBIDDEN');
      await db.query('SELECT owner_member_id FROM voucher_ownerships WHERE voucher_id=$1 FOR UPDATE',[pin.id]);
      const pkg = (await db.query<{id:string;name:string;sku_ref:string;version:number;product_type:string}>(`
        SELECT p.id,p.name,s.sku_ref,s.version,s.product_type FROM packages p
        JOIN LATERAL (SELECT * FROM package_specs WHERE package_id=p.id ORDER BY version DESC LIMIT 1) s ON true
        WHERE p.kind='RO' AND p.code=$1 AND p.is_active AND s.product_type='PHYSICAL'
          AND s.value_idr=$2 AND EXISTS(
            SELECT 1 FROM ro_pin_package_links l WHERE l.pin_type_code=$3 AND l.package_id=p.id
              AND l.enabled AND l.id=(SELECT max(id) FROM ro_pin_package_links
                WHERE pin_type_code=l.pin_type_code AND package_id=l.package_id))
        FOR SHARE OF p`,[input.packageCode,pin.pin_value_idr,pin.pin_type_code])).rows[0];
      if (!pkg) throw new LoginError('INVALID_INPUT');
      const address = (await db.query<{recipient_name:string;recipient_phone:string;address_details:AddressDetails}>(
        'SELECT recipient_name,recipient_phone,address_details FROM member_addresses WHERE member_id=$1 FOR SHARE',
        [actor.memberId])).rows[0];
      if (!address) throw new LoginError('INVALID_INPUT');
      const order = (await db.query<{id:string}>(`INSERT INTO orders(member_id,package_id,kind,status)
        VALUES($1,$2,'RO','paid') RETURNING id`,[actor.memberId,pkg.id])).rows[0];
      await db.query(`INSERT INTO order_items(order_id,sku_ref,quantity,line_total_idr,product_type_snapshot)
        VALUES($1,$2,1,0,$3)`,[order.id,pkg.sku_ref,pkg.product_type]);
      await db.query(`INSERT INTO ro_pin_redemptions(voucher_id,order_id,member_id,payment_id,
        pin_type_code,pin_type_version,pin_value_idr,package_spec_version)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,[pin.id,order.id,actor.memberId,pin.payment_id,
          pin.pin_type_code,pin.pin_type_version,pin.pin_value_idr,pkg.version]);
      await db.query(`INSERT INTO order_shipments(order_id,ro_voucher_id,recipient_member_id,package_id,
        recipient_name,recipient_phone,recipient_address_snapshot,recipient_address_details,
        package_name_snapshot,changed_by_ref)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10)`,[order.id,pin.id,actor.memberId,pkg.id,
          address.recipient_name,address.recipient_phone,formatAddress(address.address_details),
          JSON.stringify(address.address_details),pkg.name,`ro:${order.id}`]);
      await db.query(`INSERT INTO ro_pin_requests(member_id,key_hash,voucher_id,package_id,order_id)
        VALUES($1,$2,$3,$4,$5)`,[actor.memberId,key,pin.id,pkg.id,order.id]);
      await recognizePinRepeatOrderSale(pool,db,order.id);
      return {orderId:order.id,replayed:false};
    });
  }
  return {choices,usePin};
}
