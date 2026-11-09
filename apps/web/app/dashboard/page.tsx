import Link from 'next/link';
import { headers } from 'next/headers';
import { getDashboardRuntime } from '../../lib/dashboard/environment';
import HepiLogo from '../../components/brand/hepi-logo';
import MemberDashboard from './member-dashboard';
import styles from './dashboard.module.css';
export default async function MemberArea(){
  const cookie=(await headers()).get('cookie');
  const data=await (async()=>{try{return await getDashboardRuntime().service.read(cookie);}catch{return null;}})();
  if(data)return <MemberDashboard initial={data}/>;
  return <main className={styles.locked}><HepiLogo/><h1>Member Area</h1><p>Dashboard memerlukan sesi akun Aktif yang sah.</p><p>Jika sudah masuk, muat ulang halaman. Data tidak ditampilkan ketika sesi atau layanan belum tersedia.</p><Link className={styles.secondary} href='/login'>Masuk ke akun Anda</Link></main>;
}

