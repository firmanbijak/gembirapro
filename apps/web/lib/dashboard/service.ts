import { requireSensitiveSession } from '../auth/sensitive-session.ts';
import { readCommissionHistory } from '../commissions/management.ts';
import type { Pool } from 'pg';
import type { createLoginService } from '../auth/service.ts';
import type { createVoucherPurchaseService } from '../vouchers/purchases.ts';
import { createMemberRepository } from '../member-api/postgres.ts';
import { transferVouchers } from '../vouchers/transfers.ts';
import { LoginError } from '../auth/primitives.ts';

type Auth = Pick<ReturnType<typeof createLoginService>, 'withSession'>;
type Wallet = Pick<ReturnType<typeof createVoucherPurchaseService>, 'wallet'>;
export function createMemberDashboard(pool: Pool, auth: Auth, wallet: Wallet) {
  return {
    async read(cookie: string | null, afterId?: string) {
      if(afterId!==undefined&&(!/^[1-9][0-9]{0,18}$/.test(afterId)||BigInt(afterId)>BigInt("9223372036854775807"))) throw new LoginError('INVALID_INPUT');
      const summary = await auth.withSession(cookie, async (db, actor) => {
        const profile = await createMemberRepository(db).findProfileById(actor.memberId);
        if (!profile || profile.status !== 'Aktif') throw new LoginError('FORBIDDEN');
        const network = (await db.query(`SELECT count(*)::text AS total,
          count(*) FILTER (WHERE status='Aktif')::text AS active FROM members WHERE sponsor_id=$1`, [actor.memberId])).rows[0] as {total:string;active:string};
        const redeemed = (await db.query(`SELECT (SELECT count(*) FROM voucher_redemptions WHERE owner_member_id=$1)
          +(SELECT count(*) FROM ro_pin_redemptions WHERE member_id=$1) AS total`, [actor.memberId])).rows[0].total as string;
        const history = (await db.query(`SELECT b.id, s.member_code AS sender, r.member_code AS recipient,
          cardinality(b.voucher_ids) AS quantity, b.created_at FROM voucher_transfer_batches b
          JOIN members s ON s.id=b.sender_member_id JOIN members r ON r.id=b.recipient_member_id
          WHERE b.sender_member_id=$1 OR b.recipient_member_id=$1 ORDER BY b.id DESC LIMIT 20`, [actor.memberId])).rows.map(r=>({id:String(r.id),sender:String(r.sender),recipient:String(r.recipient),quantity:Number(r.quantity),at:(r.created_at as Date).toISOString()}));
        const orders = (await db.query(`SELECT o.id,o.kind,o.status,coalesce(s.package_name_snapshot,p.name) AS package_name,
          m.status AS payment_status,s.status AS shipping_status,s.courier,s.tracking_number,o.created_at
          FROM orders o LEFT JOIN packages p ON p.id=o.package_id
          LEFT JOIN manual_vc_orders m ON m.order_id=o.id
          LEFT JOIN order_shipments s ON s.order_id=o.id AND s.recipient_member_id=$1
          WHERE o.member_id=$1 ORDER BY o.id DESC LIMIT 20`,[actor.memberId])).rows.map(r=>({id:String(r.id),kind:String(r.kind),status:String(r.status),packageName:r.package_name as string|null,paymentStatus:r.payment_status as string|null,shippingStatus:r.shipping_status as string|null,courier:r.courier as string|null,trackingNumber:r.tracking_number as string|null,at:(r.created_at as Date).toISOString()}));
        return {profile,role:actor.role,network,redeemed,history,orders,commissions:await readCommissionHistory(db,actor.memberId)};
      });
      // Reuse the wallet's ownership/payment/availability checks; never return secret VC codes.
      const ownWallet = ['Member','Stokis','Master Stokis'].includes(summary.role)
        ? await wallet.wallet(cookie,{afterId,limit:25}) : null;
      return {...summary,wallet:ownWallet ? {...ownWallet,vouchers:ownWallet.vouchers.map(({voucherId,status,valueGroupRef,pinValueIdr})=>({voucherId,status,valueGroupRef,pinValueIdr}))} : null};
    },
    async transfer(cookie: string|null, input: {recipientCode:string;voucherIds:string[];idempotencyKey:string}) {
      if(typeof input.recipientCode!=='string' || !/^HP[0-9]{3,19}$/i.test(input.recipientCode)
        || !Array.isArray(input.voucherIds) || input.voucherIds.length===0 || input.voucherIds.length>100
        || !input.voucherIds.every(id=>typeof id==='string'&&/^[1-9][0-9]{0,18}$/.test(id)&&BigInt(id)<=BigInt("9223372036854775807"))
        || new Set(input.voucherIds).size!==input.voucherIds.length
        || typeof input.idempotencyKey!=='string'||!/^[A-Za-z0-9._:-]{8,128}$/.test(input.idempotencyKey)) throw new LoginError('INVALID_INPUT');
      return auth.withSession(cookie,async(db,actor)=>{
        requireSensitiveSession(actor);
        const sender=await db.query("SELECT 1 FROM members WHERE id=$1 AND status='Aktif'",[actor.memberId]);
        if(!sender.rowCount || !['Member','Stokis','Master Stokis'].includes(actor.role)) throw new LoginError('FORBIDDEN');
        const recipient=(await db.query('SELECT id FROM members WHERE member_code=$1',[input.recipientCode.toUpperCase()])).rows[0];
        if(!recipient || recipient.id===actor.memberId) throw new LoginError('INVALID_INPUT');
        try{return await transferVouchers(pool,{senderMemberId:actor.memberId,recipientMemberId:recipient.id,voucherIds:input.voucherIds,idempotencyKey:input.idempotencyKey},db);}
        catch(error){if(typeof error==='object'&&error!==null&&'code' in error&&error.code==='P0001')throw new LoginError('INVALID_INPUT');throw error;}
      });
    },
  };
}
export type DashboardData = Awaited<ReturnType<ReturnType<typeof createMemberDashboard>['read']>>;
