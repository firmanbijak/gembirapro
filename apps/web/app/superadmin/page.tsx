import Link from 'next/link';
import { headers } from 'next/headers';
import HepiLogo from '../../components/brand/hepi-logo';
import { getSuperadminRuntime } from '../../lib/superadmin/environment';
import { getLoginRuntime } from '../../lib/auth/environment';
import { LoginError } from '../../lib/auth/primitives';
import MfaCheck from '../../components/auth/mfa-check';
import Operations from './operations';
import styles from '../dashboard/dashboard.module.css';
export const metadata={title:'Pusat Operasional | HepiPro',robots:{index:false,follow:false}};
export default async function SuperadminPage(){
 const cookie=(await headers()).get('cookie');
 const view=await(async()=>{try{return await getSuperadminRuntime().service.read(cookie);}catch{return null;}})();
 if(view)return <Operations initial={view}/>;
 // A valid session can outlive fresh MFA. Sending it back to /login would
 // auto-return here forever; renew MFA on this page without exposing data.
 const access=await(async()=>{
  try{
   return await getLoginRuntime().service.withSession(cookie,async(_db,actor)=>
    actor.role!=='Superadmin'?'FORBIDDEN':!actor.freshMfa?'MFA_REQUIRED':'UNAVAILABLE');
  }catch(error){
   return error instanceof LoginError&&['UNAUTHORIZED','MFA_REQUIRED'].includes(error.code)?'SIGNED_OUT':'UNAVAILABLE';
  }
 })();
 const message=access==='MFA_REQUIRED'?'Verifikasi keamanan perlu diperbarui. Gunakan kode Email untuk membuka Superadmin.':
  access==='FORBIDDEN'?'Akun ini tidak memiliki akses Superadmin.':
  access==='SIGNED_OUT'?'Masuk dengan akun Superadmin untuk melanjutkan.':
  'Layanan Superadmin belum dapat dimuat. Coba muat ulang halaman; login ulang tidak diperlukan jika sesi masih aktif.';
 return <main className={styles.locked}><HepiLogo/><h1>Pusat Operasional</h1><p>{message}</p>
  {access==='MFA_REQUIRED'&&<MfaCheck defaultOpen refreshOnSuccess/>}
  {access==='FORBIDDEN'?<Link className={styles.secondary} href='/dashboard'>Kembali ke Member Area</Link>:
   <Link className={styles.secondary} href='/login?switch=1'>{access==='SIGNED_OUT'?'Masuk dengan akun Superadmin':'Gunakan akun lain'}</Link>}
 </main>;
}
