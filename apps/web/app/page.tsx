import Image from 'next/image';
import Link from 'next/link';
import HepiLogo from '../components/brand/hepi-logo';
import styles from './home.module.css';

const features = [
  { icon: 'jaringan', title: 'Hubungan yang terus tumbuh', description: 'Kenalkan HepiPro, sapa prospek, dan dampingi langkah berikutnya melalui Smart CRM.', href: '/dashboard/crm', link: 'Buka Smart CRM' },
  { icon: 'dompet', title: 'PIN dalam kendali Anda', description: 'Lihat PIN Anda, periksa statusnya, dan kelola transfer dari Member Area.', href: '/dashboard#wallet', link: 'Lihat wallet PIN' },
  { icon: 'produk', title: 'Pesanan mudah dipantau', description: 'Ikuti status pesanan dan pengiriman produk dalam satu tempat.', href: '/dashboard#pesanan', link: 'Pantau pesanan' },
];

export default function Home() {
  return <main className={styles.page} id="beranda">
    <a className={styles.skip} href="#konten">Langsung ke konten</a>
    <div className={styles.container}>
      <header className={styles.header}>
        <Link className={styles.logo} href="/" aria-label="Beranda HepiPro"><HepiLogo /></Link>
        <nav className={styles.nav} aria-label="Navigasi utama">
          <a href="#fitur" className={styles.featureLink}>Kenali HepiPro</a>
          <Link href="/login" className={styles.secondary}>Masuk</Link>
        </nav>
      </header>
      <section className={styles.hero} id="konten" aria-labelledby="hero-title">
        <div className={styles.copy}>
          <p className={styles.eyebrow}><span aria-hidden="true" />RUANG TUMBUH ANDA</p>
          <h1 id="hero-title">Bisnismu.<br />Jaringanmu.<br /><span>Satu genggaman.</span></h1>
          <p className={styles.lead}>Kelola hubungan, PIN, dan aktivitas member dengan lebih mudah. Mulai langkah Anda bersama HepiPro.</p>
          <div className={styles.actions}>
            <Link href="/login" className={styles.primary}>Masuk ke HepiPro <span aria-hidden="true">→</span></Link>
            <Link href="/register" className={styles.outline}>Daftar Member</Link>
          </div>
          <p className={styles.hint}>Punya link referral? Mulai pendaftaran melalui link yang Anda terima.</p>
        </div>
        <div className={styles.visual}>
          <span className={styles.halo} aria-hidden="true" />
          <Image src="/brand/v2/mascot/hepi-menyambut.png" alt="Hepi menyambut Anda di HepiPro" width={312} height={282} priority className={styles.mascot} />
          <div className={styles.visualNote}><Image src="/brand/v2/icons/aktivitas.svg" width={28} height={28} alt="" /><span>Langkah kecil,<br /><strong>hubungan yang tumbuh.</strong></span></div>
        </div>
      </section>
      <section className={styles.features} id="fitur" aria-labelledby="features-title">
        <div className={styles.sectionHeading}><p className={styles.eyebrow}>LEBIH DEKAT. LEBIH MUDAH.</p><h2 id="features-title">Aktivitas penting, satu tempat.</h2></div>
        <div className={styles.cards}>{features.map(feature => <article className={styles.card} key={feature.icon}>
          <span className={styles.icon}><Image src={'/brand/v2/icons/' + feature.icon + '.svg'} width={28} height={28} alt="" /></span>
          <h3>{feature.title}</h3><p>{feature.description}</p><Link href={feature.href}>{feature.link} <span aria-hidden="true">→</span></Link>
        </article>)}</div>
      </section>
      <footer className={styles.footer}>
        <p>HepiPro <span aria-hidden="true">·</span> Tumbuh bersama, setiap hari.</p>
        <nav aria-label="Dokumen keanggotaan"><Link href="/syarat-keanggotaan">Syarat Keanggotaan</Link><Link href="/kebijakan-privasi">Kebijakan Privasi</Link></nav>
      </footer>
    </div>
  </main>;
}
