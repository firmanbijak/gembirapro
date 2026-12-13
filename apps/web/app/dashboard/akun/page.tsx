import Link from 'next/link';
import MemberIdentity from '../../../components/auth/member-identity';
import AccountAccessControls from '../../../components/auth/account-access-controls';
import GoogleControls from '../../../components/auth/google-controls';
import HepiLogo from '../../../components/brand/hepi-logo';
import styles from '../../login/login.module.css';
export const metadata={title:'Keamanan Akun — HepiPro',robots:{index:false,follow:false}};
export default function AccountPage(){
 return <main className={styles.page}><section className={styles.card} style={{maxWidth:560,margin:'auto'}}><HepiLogo/><h1>Keamanan akun</h1>
  <p>Gunakan sesi member dan verifikasi keamanan untuk mengubah Email.</p><MemberIdentity/><AccountAccessControls/><GoogleControls mode="link"/><Link href="/dashboard" className={styles.textButton}>Kembali ke Dashboard</Link>
 </section></main>;
}
