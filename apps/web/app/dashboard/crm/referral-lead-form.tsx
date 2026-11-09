'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import css from './crm.module.css';
import base from '../dashboard.module.css';
type Info = { ready: boolean; privacyVersion: string | null };
export default function ReferralLeadForm({ referral }: { referral: string }) {
  const [info, setInfo] = useState<Info | null>(null), [sent, setSent] = useState(false), [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false), [message, setMessage] = useState('');
  useEffect(() => { let active = true; void fetch(`/v1/crm/referral?ref=${encodeURIComponent(referral)}`, { cache: 'no-store' }).then(async r => { if (r.ok && active) setInfo(await r.json()); }).catch(() => {}); return () => { active = false; }; }, [referral]);
  async function post(value: Record<string, unknown>) {
    const response = await fetch('/v1/crm/referral', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) });
    if (!response.ok) throw new Error(response.status === 429 ? 'Terlalu banyak percobaan. Silakan tunggu sebelum mencoba lagi.' : response.status === 503 ? 'Layanan belum tersedia. Permintaan belum dikonfirmasi.' : 'Verifikasi belum berhasil. Periksa kode atau mulai kembali.');
  }
  return <section className={css.publicForm}><h2>Ingin tahu lebih lanjut?</h2><p>Ajukan permintaan informasi kepada pemilik referral {referral}. Tidak perlu memiliki akun.</p>
    {!info?.ready ? <p>Permintaan informasi belum tersedia sampai dokumen privasi resmi dan layanan siap.</p> : done ? <p role='status'>Permintaan Anda tersimpan. Ini belum merupakan pendaftaran member.</p> : <>
      {!sent ? <form className={css.form} onSubmit={async event => { event.preventDefault(); const f = new FormData(event.currentTarget); setBusy(true); setMessage(''); try { await post({ action: 'start', ref: referral, name: f.get('name'), email: f.get('email'), requestContact: f.get('request') === 'on', privacyVersion: info.privacyVersion }); setSent(true); setMessage('Kode verifikasi telah dikirim ke Email Anda.'); } catch (error) { setMessage((error as Error).message); } finally { setBusy(false); } }}><label>Nama Anda<input name='name' required maxLength={200} autoComplete='name'/></label><label>Email Anda<input name='email' required type='email' maxLength={254} autoComplete='email'/></label><label className={css.check}><input name='request' type='checkbox' required/>Saya meminta dihubungi oleh pemilik referral mengenai HepiPro.</label><small>Baca <Link href='/kebijakan-privasi'>Kebijakan Privasi</Link> versi {info.privacyVersion}. Permintaan ini tidak menjadi izin pemasaran massal.</small><button className={base.primary} disabled={busy}>Minta informasi</button></form> : <form className={css.form} onSubmit={async event => { event.preventDefault(); const f = new FormData(event.currentTarget); setBusy(true); setMessage(''); try { await post({ action: 'verify', code: f.get('code') }); setDone(true); } catch (error) { setMessage((error as Error).message); } finally { setBusy(false); } }}><label>Kode verifikasi Email<input name='code' required inputMode='numeric' autoComplete='one-time-code' pattern='[0-9]{6,10}' maxLength={10}/></label><button className={base.primary} disabled={busy}>Konfirmasi permintaan</button><button type='button' className={base.quiet} disabled={busy} onClick={() => { setSent(false); setMessage(''); }}>Mulai kembali</button></form>}
      <p role='status' aria-live='polite'>{message}</p>
    </>}
  </section>;
}
