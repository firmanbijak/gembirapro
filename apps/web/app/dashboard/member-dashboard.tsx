'use client';
import SectionMenu from '../../components/navigation/section-menu';
import { useState } from 'react';
import MfaCheck from '../../components/auth/mfa-check';
import Link from 'next/link';
import Image from 'next/image';
import HepiLogo from '../../components/brand/hepi-logo';
import type { DashboardData } from '../../lib/dashboard/service';
import styles from './dashboard.module.css';
const date=(value:string)=>new Date(value).toLocaleDateString('id-ID',{day:'numeric',month:'short',year:'numeric'});
const payment:Record<string,string>={WAITING_PAYMENT:'Menunggu Pembayaran',WAITING_VERIFICATION:'Menunggu Verifikasi',PAID:'Lunas',REJECTED:'Ditolak'};
export default function MemberDashboard({initial}:{initial:DashboardData}){
  const [data,setData]=useState(initial);const [selected,setSelected]=useState<string[]>([]);
  const [recipient,setRecipient]=useState('');const [message,setMessage]=useState('');const [busy,setBusy]=useState(false);
  const [attempt,setAttempt]=useState<{payload:string;key:string}|null>(null);
  const [confirm,setConfirm]=useState(false);
  const referral=`https://hepipro.com/${data.profile.memberCode.toLowerCase()}`;
  async function reload(afterId?:string){
    const response=await fetch(`/v1/member-dashboard${afterId?`?afterId=${encodeURIComponent(afterId)}`:''}`,{cache:'no-store'});
    if(!response.ok)throw new Error('Data belum dapat diperbarui. Silakan coba lagi.');
    const fresh:DashboardData=await response.json();
    setData(old=>afterId&&old.wallet&&fresh.wallet?{...fresh,wallet:{...fresh.wallet,vouchers:[...old.wallet.vouchers,...fresh.wallet.vouchers]}}:fresh);
  }
  async function transfer(){
    setBusy(true);setMessage('');
    const payload=JSON.stringify({recipientCode:recipient.trim().toUpperCase(),voucherIds:[...selected].sort()});
    const key=attempt?.payload===payload?attempt.key:crypto.randomUUID();setAttempt({payload,key});
    try{
      const response=await fetch('/v1/member-dashboard/transfer',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...JSON.parse(payload),idempotencyKey:key})});
      if(!response.ok)throw new Error(response.status===401?'Sesi berakhir. Masuk kembali untuk melanjutkan.':'Transfer ditolak. Periksa kode penerima dan kepemilikan PIN; semua PIN harus Available.');
      setSelected([]);setRecipient('');setConfirm(false);setAttempt(null);
      setMessage('Transfer berhasil. Semua PIN telah dipindahkan.');
      try{await reload();}catch{setMessage('Transfer berhasil. Muat ulang halaman untuk melihat saldo terbaru.');}
    }catch(error){setMessage(error instanceof Error?error.message:'Transfer belum terkonfirmasi. Coba lagi dengan pilihan yang sama.');}
    finally{setBusy(false);}
  }
  async function share(){try{await navigator.clipboard.writeText(referral);setMessage('Link referral disalin.');}catch{setMessage('Salin link referral yang ditampilkan.');}}
  async function logout(){setBusy(true);try{const r=await fetch('/v1/auth/logout',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});if(!r.ok)throw new Error();window.location.reload();}catch{setMessage('Belum berhasil keluar. Coba lagi.');setBusy(false);}}
  return <div className={styles.shell}>
    <aside className={styles.sidebar}><Link href='/dashboard' aria-label='Beranda HepiPro'><HepiLogo /></Link><p className={styles.navLabel}>MEMBER AREA</p>
      <SectionMenu><nav aria-label='Navigasi member'><a href='#ringkasan' aria-current='page'>Beranda</a><Link href='/dashboard/crm'>CRM Saya</Link><a href='#wallet'>Dompet PIN</a><Link href='/dashboard/beli-pin'>Beli PIN</Link><Link href='/dashboard/repeat-order'>Repeat Order</Link><a href='#jaringan'>Jaringan saya</a><a href='#pesanan'>Pesanan & pengiriman</a><a href='#komisi'>Alokasi komisi</a><Link href='/dashboard/daftarkan-member'>Registrasi Member</Link>
      {data.role==='Superadmin'&&<><Link href='/superadmin'>Pusat Operasional</Link><Link href='/superadmin/rekening-bank'>Rekening perusahaan</Link><Link href='/superadmin/registrasi'>Dokumen registrasi</Link></>}</nav></SectionMenu>
      <button onClick={logout} disabled={busy} className={styles.quiet}>Keluar akun</button><small>HepiPro · Tumbuh bersama</small>
    </aside>
    <main className={styles.main} id='ringkasan'><header className={styles.top}><div><p className={styles.eyebrow}>RUANG TUMBUH ANDA</p><h1>Dashboard Member</h1></div><span className={styles.account}>{data.profile.memberCode} · {data.role}</span></header>
      <section className={styles.hero}><div><span className={styles.badge}>{data.profile.status}</span><h2>Langkah kecil.<br/>Peluang lebih besar.</h2><p>Kelola PIN, ajak member baru, dan pantau pesanan dalam satu tempat.</p><Link className={styles.primary} href='/dashboard/daftarkan-member'><span aria-hidden="true">+</span> Daftarkan Member Baru</Link></div><Image src='/brand/v2/mascot/hepi-menyambut.png' alt='Maskot Hepi menyambut Anda' width={312} height={282} priority /></section>
      <div className={styles.stats}><article><span>PIN Available</span><strong>{data.wallet?.available??'—'}</strong><small>{data.wallet?'Siap digunakan atau ditransfer':'Wallet tidak tersedia untuk role ini'}</small></article><article><span>PIN Redeemed</span><strong>{data.redeemed}</strong><small>Redeem dengan PIN milik Anda</small></article><article><span>Member langsung</span><strong>{data.network.total}</strong><small>{data.network.active} member Aktif</small></article></div>
      <p role='status' aria-live='polite' className={styles.message}>{message}</p>
      <div className={styles.grid}><section className={styles.card} id='wallet'><div className={styles.heading}><div><p className={styles.eyebrow}>WALLET SAYA</p><h2>PIN Anda</h2></div><span className={styles.badge}>PIN</span></div><p className={styles.muted}>Pilih satu atau beberapa PIN Available untuk transfer. Kode rahasia tidak ditampilkan.</p>
        {data.wallet?.vouchers.length?<div className={styles.voucherList}>{data.wallet.vouchers.map(v=><label key={v.voucherId} className={styles.voucher}><input type='checkbox' disabled={busy||v.status!=='Available'} checked={selected.includes(v.voucherId)} onChange={e=>{setConfirm(false);setSelected(old=>e.target.checked?[...old,v.voucherId]:old.filter(id=>id!==v.voucherId));}}/><span><b>PIN #{v.voucherId}</b><small>Jenis PIN: {v.valueGroupRef??'Belum tersedia'}{v.pinValueIdr?` · Rp${new Intl.NumberFormat('id-ID').format(BigInt(v.pinValueIdr))}`:''}</small></span><span className={styles.status}>{v.status}</span></label>)}</div>:<div className={styles.empty}><Image src='/brand/v2/mascot/hepi-empty-data.png' width={112} height={91} alt=''/><p>{data.wallet?'Belum ada PIN di Dompet PIN Anda.':'Dompet PIN belum tersedia untuk akun ini.'}</p></div>}
        {data.wallet?.nextAfterId&&<button className={styles.quiet} disabled={busy} onClick={async()=>{setBusy(true);try{await reload(data.wallet!.nextAfterId!);}catch{setMessage('PIN berikutnya belum dapat dimuat.');}finally{setBusy(false);}}}>Muat PIN berikutnya</button>}
        {data.wallet&&<MfaCheck/>}{data.wallet&&<form className={styles.transfer} onSubmit={e=>{e.preventDefault();if(confirm)void transfer();else setConfirm(true);}}><h3>Transfer PIN</h3><label htmlFor='recipient'>Kode member penerima</label><input id='recipient' required pattern='[Hh][Pp][0-9]{3,19}' placeholder='HP001' autoComplete='off' value={recipient} disabled={busy} onChange={e=>{setRecipient(e.target.value);setConfirm(false);}}/><small>{selected.length} PIN dipilih · maksimal 100 PIN per transfer</small>{confirm&&<p>Kirim {selected.length} PIN ke <b>{recipient.toUpperCase()}</b>?</p>}<button className={styles.primary} disabled={busy||selected.length===0||selected.length>100}>{busy?'Memproses…':confirm?'Konfirmasi transfer':`Transfer ${selected.length||''} PIN`}</button></form>}
      </section><div className={styles.stack}><section className={styles.card}><p className={styles.eyebrow}>AJAK TUMBUH BERSAMA</p><h2>Link referral pribadi</h2><p className={styles.muted}>Bagikan link Anda. PIN wallet tetap privat.</p><code className={styles.referral}>{referral}</code><button className={styles.secondary} onClick={share}>Salin link referral</button></section>
      <section className={styles.card} id='jaringan'><p className={styles.eyebrow}>PROFIL & JARINGAN</p><h2>Keanggotaan Anda</h2><Link className={styles.quiet} href='/dashboard/akun'>Profil, NIK & keamanan akun</Link><dl><dt>Kode member</dt><dd>{data.profile.memberCode}</dd><dt>Status</dt><dd>{data.profile.status}</dd><dt>Sponsor langsung</dt><dd>{data.profile.sponsorCode??'Belum tercatat'}</dd><dt>Bergabung</dt><dd>{date(data.profile.createdAt)}</dd><dt>Member langsung Aktif</dt><dd>{data.network.active} dari {data.network.total}</dd></dl><p className={styles.muted}>Ringkasan hanya member yang disponsori langsung.</p></section></div></div>
      <section className={styles.card} id='komisi'><h2>Alokasi komisi</h2><p className={styles.muted}>20 alokasi terbaru milik Anda. Alokasi bukan saldo yang sudah dicairkan.</p><p>Closing produk valid: {data.commissions.validClosings} · {data.commissions.qualified?'Qualified':'Belum Qualified'}</p>{data.commissions.recent.length?<><p>Total 20 alokasi terbaru: <b>Rp{new Intl.NumberFormat('id-ID').format(BigInt(data.commissions.recentTotalIdr))}</b></p><ul className={styles.history}>{data.commissions.recent.map(c=><li key={c.id}><span>{c.commission_kind}{c.generation?` Gen ${c.generation}`:''} · Order #{c.order_id}<small>{date(c.created_at)}</small></span><b>Rp{new Intl.NumberFormat('id-ID').format(BigInt(c.amount_idr))}</b></li>)}</ul></>:<p className={styles.muted}>Belum ada alokasi komisi yang tercatat.</p>}</section>
      <section className={styles.card} id='pesanan'><p className={styles.eyebrow}>PANTAU PERJALANANNYA</p><h2>Pesanan & pengiriman</h2><p className={styles.muted}>20 pesanan terbaru milik akun Anda. Status pembayaran dan pengiriman ditampilkan terpisah.</p>{data.orders.length?<div className={styles.orders}>{data.orders.map(o=><article key={o.id}><div><b>Order #{o.id}</b><small>{date(o.at)} · {o.kind==='VOUCHER_PURCHASE'?'Pembelian PIN':o.kind==='RO'?'Repeat Order':'Paket Registrasi'}</small><p>{o.packageName??'PIN perusahaan'}</p></div><div>{o.paymentStatus&&<p>Pembayaran: {payment[o.paymentStatus]??o.paymentStatus}</p>}{o.shippingStatus?<><span className={styles.status}>{o.shippingStatus}</span>{o.trackingNumber&&<p>{o.courier} · Resi {o.trackingNumber}</p>}</>:<span className={styles.muted}>{o.kind==='VOUCHER_PURCHASE'?'Tanpa pengiriman produk':'Detail pengiriman belum tersedia'}</span>}</div></article>)}</div>:<p className={styles.muted}>Belum ada pesanan.</p>}</section>
      <section className={styles.card}><h2>Histori transfer PIN</h2><p className={styles.muted}>20 transfer terbaru. Transfer bukan bukti pembayaran.</p>{data.history.length?<ul className={styles.history}>{data.history.map(h=><li key={h.id}><span>{h.sender===data.profile.memberCode?'Keluar ke':'Masuk dari'} <b>{h.sender===data.profile.memberCode?h.recipient:h.sender}</b><small>{date(h.at)}</small></span><b>{h.quantity} PIN</b></li>)}</ul>:<p className={styles.muted}>Belum ada transfer.</p>}</section>
    </main></div>;
}
