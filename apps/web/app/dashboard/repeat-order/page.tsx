import Link from 'next/link';
import { headers } from 'next/headers';
import { getPool } from '../../../lib/member-api/postgres.ts';
import { getLoginRuntime } from '../../../lib/auth/environment.ts';
import { createPinRepeatOrder } from '../../../lib/vouchers/pin-repeat-order.ts';
import HepiLogo from '../../../components/brand/hepi-logo';
import styles from '../../register/registration.module.css';
import RepeatOrderForm from './repeat-order-form';

export const metadata={title:'Repeat Order | HepiPro',robots:{index:false,follow:false}};
export default async function RepeatOrderPage(){
  const cookie=(await headers()).get('cookie');
  const data=await (async()=>{try{return await createPinRepeatOrder(getPool(),getLoginRuntime().service).choices(cookie);}catch{return null;}})();
  return <main className={styles.page}><section className={styles.card}><HepiLogo/>
    <h1>Repeat Order</h1><p>Gunakan PIN yang tersedia di Dompet PIN untuk satu paket produk yang sesuai. Alamat pengiriman mengikuti Profil Member.</p>
    {data?<RepeatOrderForm initial={data}/>:<p>Masuk sebagai member aktif untuk melihat pilihan Repeat Order.</p>}
    <Link href='/dashboard'>Kembali ke Beranda</Link>
  </section></main>;
}
