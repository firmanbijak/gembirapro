import Link from 'next/link';
import GoogleControls from '../../../components/auth/google-controls';
import MfaCheck from '../../../components/auth/mfa-check';
import styles from '../../login/login.module.css';
export const metadata={title:'Google OAuth | HepiPro',robots:{index:false,follow:false}};
export default function GoogleOAuthPage(){return <main className={styles.page}><section className={styles.card}>
  <h1>Google OAuth</h1><p>Akun HepiPro aktif ditautkan otomatis saat login dengan Email Gmail atau Google Workspace yang sama.</p>
  <MfaCheck refreshOnSuccess/><GoogleControls mode="settings"/><Link href="/superadmin">Kembali ke Superadmin</Link>
</section></main>;}
