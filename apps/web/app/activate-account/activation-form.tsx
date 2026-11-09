'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import styles from '../login/login.module.css';

export default function ActivationForm({minimumLength}:{minimumLength:number|null}){
 const token=useRef<string|null>(null),loaded=useRef(false),lock=useRef(false),errorRef=useRef<HTMLParagraphElement>(null);
 const [ready,setReady]=useState(false),[hasToken,setHasToken]=useState(false),[done,setDone]=useState(false),[busy,setBusy]=useState(false);
 const [password,setPassword]=useState(''),[confirmation,setConfirmation]=useState(''),[show,setShow]=useState(false),[email,setEmail]=useState('');
 const [error,setError]=useState(''),[notice,setNotice]=useState('');
 useEffect(()=>{
  if(loaded.current)return;loaded.current=true;
  const value=new URLSearchParams(window.location.hash.slice(1)).get('token');
  // Fragment never reaches request URLs; remove it before any API request.
  if(window.location.hash)window.history.replaceState(null,'',window.location.pathname);
  token.current=value;
  Promise.resolve().then(()=>{setHasToken(!!value);setReady(true);});
 },[]);
 useEffect(()=>{if(error)errorRef.current?.focus();},[error]);
 async function submit(action:'activate'|'resend'){
  if(lock.current)return;lock.current=true;setBusy(true);setError('');setNotice('');
  try{
   if(action==='activate'&&password!==confirmation){setError('Kedua kata sandi belum sama.');return;}
   const response=await fetch('/v1/auth/activation/'+action,{method:'POST',credentials:'same-origin',cache:'no-store',
    headers:{'Content-Type':'application/json'},body:JSON.stringify(action==='activate'?{token:token.current,password}:{email})});
   if(!response.ok){setError(response.status===429?'Terlalu banyak percobaan. Tunggu sebelum mencoba lagi.':
    response.status===422?'Tautan sudah digunakan, kedaluwarsa, atau tidak berlaku. Minta tautan baru di bawah.':
    response.status===400?'Periksa isian dan panjang kata sandi Anda.':'Layanan belum tersedia. Silakan coba kembali.');return;}
   if(action==='activate'){token.current=null;setPassword('');setConfirmation('');setDone(true);}
   else setNotice('Jika akun menunggu aktivasi, tautan akan dikirim ke Email terverifikasi. Periksa Email dan folder spam.');
  }catch{setError('Koneksi terputus. Coba lagi; jika tautan sudah digunakan, masuk dengan kata sandi yang baru dibuat.');}
  finally{lock.current=false;setBusy(false);}
 }
 return <>
  <div className={styles.cardHeading}><p className={styles.kicker}>AKUN HEPIPRO ANDA</p><h2 id="activation-title">{done?'Akun Anda siap':'Buat kata sandi'}</h2>
   <p className={styles.description}>{done?'Gunakan Email terverifikasi dan kata sandi baru untuk masuk.':'Hanya Anda yang menentukan kata sandi. Jangan bagikan tautan atau kata sandi kepada siapa pun.'}</p></div>
  {done?<Link className={styles.submit} href="/login?switch=1">Masuk ke HepiPro →</Link>:<>
   {ready&&hasToken&&minimumLength!==null&&<form onSubmit={event=>{event.preventDefault();void submit('activate');}} aria-busy={busy}>
    <fieldset className={styles.fields} disabled={busy}><legend className={styles.srOnly}>Kata sandi akun baru</legend>
     <label htmlFor="new-password">Kata sandi baru</label><input id="new-password" name="password" type={show?'text':'password'} minLength={minimumLength} required autoComplete="new-password" value={password} onChange={event=>setPassword(event.target.value)}/>
     <small>Minimal {minimumLength} karakter.</small>
     <label htmlFor="confirm-password">Ulangi kata sandi</label><input id="confirm-password" name="confirmation" type={show?'text':'password'} minLength={minimumLength} required autoComplete="new-password" value={confirmation} onChange={event=>setConfirmation(event.target.value)}/>
     <button type="button" className={styles.textButton} aria-pressed={show} onClick={()=>setShow(!show)}>{show?'Sembunyikan kata sandi':'Tampilkan kata sandi'}</button>
     <button type="submit" className={styles.submit}>{busy?'Memproses…':'Simpan kata sandi'}</button>
    </fieldset>
   </form>}
   {!ready&&<p role="status">Memeriksa tautan…</p>}
   {ready&&!hasToken&&<p className={styles.description}>Buka tautan pribadi dari Email aktivasi. Jika belum diterima, minta pengiriman ulang.</p>}
   {minimumLength===null&&<p className={styles.description}>Konfigurasi keamanan akun belum tersedia. Aktivasi belum dapat dilanjutkan.</p>}
   <details style={{marginTop:20}}><summary className={styles.textButton}>Kirim ulang tautan aktivasi</summary>
    <form onSubmit={event=>{event.preventDefault();void submit('resend');}} aria-busy={busy}><fieldset className={styles.fields} disabled={busy}>
     <legend className={styles.srOnly}>Pengiriman ulang aktivasi akun</legend>
     <label htmlFor="activation-email">Email pendaftaran</label><input id="activation-email" type="email" autoComplete="email" required value={email} onChange={event=>setEmail(event.target.value)}/>
     <button type="submit" className={styles.submit}>{busy?'Memproses…':'Kirim tautan aktivasi'}</button>
    </fieldset></form>
   </details>
  </>}
  <div className={styles.feedback}><p role="alert" className={styles.error} hidden={!error} tabIndex={-1} ref={errorRef}>{error}</p><p role="status" className={styles.notice}>{notice}</p></div>
  {!done&&<Link href="/login?switch=1" className={styles.textButton}>Sudah membuat kata sandi? Masuk</Link>}
 </>;
}
