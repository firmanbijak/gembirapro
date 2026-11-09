import Link from "next/link";
import { notFound } from "next/navigation";
import { getPool, createMemberRepository } from "../../lib/member-api/postgres.ts";
import { findActiveSponsor } from "../../lib/member-api/service.ts";
import styles from "../register/registration.module.css";
import Image from "next/image";
import HepiLogo from "../../components/brand/hepi-logo";
import ReferralMemory from '../../components/auth/referral-memory';
import ReferralLeadForm from '../dashboard/crm/referral-lead-form';

export default async function ReferralPage({params}:{params:Promise<{referral:string}>}){
  const {referral}=await params;if(!/^HP[0-9]{3,19}$/i.test(referral))notFound();
  let active=false;let unavailable=false;
  try{active=!!await findActiveSponsor(createMemberRepository(getPool()),referral);}catch{unavailable=true;}
  return <main className={styles.page}><section className={styles.card}>
    <HepiLogo /><div className={styles.welcome}><h1>Mulai bersama HepiPro</h1>
    <Image src="/brand/v2/mascot/hepi-menyambut.png" alt="" width={112} height={101} className={styles.mascot} /></div>
    {active?<><ReferralMemory code={referral}/><p>Referral {referral.toUpperCase()}. Pilih produk dan lanjutkan pendaftaran dalam satu alur.</p>
      <Link href={`/register?ref=${encodeURIComponent(referral.toUpperCase())}`}>Daftar member</Link><Link href={'/login?ref='+encodeURIComponent(referral.toUpperCase())}>Sudah punya akun? Masuk</Link><ReferralLeadForm referral={referral.toUpperCase()}/></>:
      <p>{unavailable?"Layanan sedang tidak tersedia. Silakan coba kembali.":"Referral tidak valid atau sponsor tidak Aktif."}</p>}
  </section></main>;
}
