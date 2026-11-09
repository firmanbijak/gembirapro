import type { ReactNode } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import HepiLogo from '../../components/brand/hepi-logo';
import styles from './login.module.css';
export default function AuthShell({children,headingId='login-title',newMember=false}:{children:ReactNode;headingId?:string;newMember?:boolean}){
 return <main className={styles.page}><div className={styles.layout}>
  <section className={styles.welcome} aria-labelledby="welcome-title">
   <Link href="/" className={styles.logo} aria-label="Beranda HepiPro"><HepiLogo/></Link>
   <div className={styles.intro}><p className={styles.eyebrow}><span aria-hidden="true"/>{newMember?'LANGKAH PERTAMA ANDA':'SENANG BERTEMU LAGI'}</p>
    <h1 id="welcome-title">{newMember?'Selamat':'Selamat Datang'}<br/><span>{newMember?'Bergabung!':'Kembali!'}</span></h1>
    <p className={styles.tagline}>Bisnismu. Jaringanmu.<br className={styles.desktopBreak}/> Dalam Satu Genggaman.</p>
   </div>
   <div className={styles.illustration} aria-hidden="true"><div className={styles.orbit}/><span className={styles.sparkBlue}/><span className={styles.sparkOrange}/>
    <Image src={newMember?"/brand/v2/mascot/hepi-menyambut.png":"/brand/v2/mascot/hepi-login.png"} alt="" width={newMember?312:1122} height={newMember?282:1402} sizes="(max-width: 359px) 62px, (max-width: 899px) 78px, 224px" priority className={styles.mascot}/>
    <span className={styles.hello}>Hai, Hepi di sini! <span aria-hidden="true">✦</span></span>
   </div>
  </section>
  <section className={styles.card} aria-labelledby={headingId}>{children}</section>
 </div><footer className={styles.footer}>HepiPro <span aria-hidden="true">·</span> Tumbuh bersama, setiap hari.</footer></main>;
}
