import Link from 'next/link';
import { headers } from 'next/headers';
import { getManualPaymentRuntime } from '../../../lib/payments/environment.ts';
import { lockActiveMember } from '../../../lib/member-api/status.ts';
import HepiLogo from '../../../components/brand/hepi-logo';
import styles from '../../register/registration.module.css';
import BuyPinForm from './buy-pin-form';

type Offer={id:string;code:string;pinTypeName:string;pinValueIdr:string;voucherQuantity:number;
  minimumVouchers:number;grossTotalIdr:string;rebateIdr:string;payableTotalIdr:string};
type Bank={id:string;bankCode:string;bankName:string;accountNumber:string;holderName:string};
export const metadata={title:'Beli PIN | HepiPro',robots:{index:false,follow:false}};
export default async function BuyPinPage(){
  const cookie=(await headers()).get('cookie');
  const data=await (async()=>{try{
    const runtime=getManualPaymentRuntime();
    const offers=await runtime.auth.withSession(cookie,async(db,actor)=>{
      if(!['Member','Stokis','Master Stokis'].includes(actor.role)||!await lockActiveMember(db,actor.memberId))return null;
      return (await db.query<Offer>(`SELECT g.id,g.code,t.name AS "pinTypeName",g.pin_value_idr AS "pinValueIdr",
        g.voucher_quantity AS "voucherQuantity",g.minimum_vouchers AS "minimumVouchers",
        g.gross_total_idr AS "grossTotalIdr",g.rebate_idr AS "rebateIdr",g.payable_total_idr AS "payableTotalIdr"
        FROM voucher_purchase_groups g JOIN pin_types t ON t.code=g.value_group_ref AND t.version=g.pin_type_version
        WHERE g.buyer_role=$1 AND g.enabled AND t.enabled
          AND g.id=(SELECT id FROM voucher_purchase_groups WHERE code=g.code AND buyer_role=g.buyer_role ORDER BY version DESC LIMIT 1)
          AND t.version=(SELECT max(version) FROM pin_types WHERE code=t.code)
        ORDER BY g.id DESC LIMIT 100`,[actor.role])).rows;
    });
    if(!offers)return null;
    const banks=await runtime.service.listBanks(cookie) as Bank[];
    return {offers,banks};
  }catch{return null;}})();
  return <main className={styles.page}><section className={styles.card}><HepiLogo/>
    <h1>Beli PIN</h1><p>Pilih Jenis PIN dan rekening resmi. PIN masuk Dompet PIN hanya setelah pembayaran diverifikasi perusahaan.</p>
    {data?<BuyPinForm offers={data.offers} banks={data.banks}/>:<p>Masuk sebagai member aktif untuk melihat penawaran resmi.</p>}
    <Link href='/dashboard'>Kembali ke Beranda</Link>
  </section></main>;
}
