import {headers} from 'next/headers';
import {redirect} from 'next/navigation';
import Link from 'next/link';
import {getLoginRuntime} from '../../../lib/auth/environment';
import MfaCheck from '../../../components/auth/mfa-check';
import AuthShell from '../auth-shell';
import styles from '../login.module.css';
export const metadata={title:'Verifikasi Google | HepiPro',robots:{index:false,follow:false}};
export default async function GoogleMfaPage(){
  const cookie=(await headers()).get('cookie');
  const actor=await(async()=>{try{return await getLoginRuntime().service.authenticate(cookie);}catch{return null;}})();
  if(actor)redirect(actor.role==='Superadmin'?'/superadmin':'/dashboard');
  return <AuthShell mobileLogin headingId="google-mfa-title"><div className={styles.loginExperience}>
    <div className={styles.cardHeading}><h2 id="google-mfa-title">Selesaikan login Google</h2></div>
    <p>Untuk melindungi akun Anda, selesaikan verifikasi keamanan sebelum masuk ke dashboard.</p>
    <MfaCheck defaultOpen redirectAfterLogin/>
    <p className={styles.signup}><Link href="/login?switch=1">Gunakan akun lain</Link></p>
  </div></AuthShell>;
}
