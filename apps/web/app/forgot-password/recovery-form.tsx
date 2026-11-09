'use client';
import Link from 'next/link';
import { useRef,useState } from 'react';
import styles from '../login/login.module.css';

export default function RecoveryForm({minimumLength}:{minimumLength:number|null}){
 const [email,setEmail]=useState(''),[code,setCode]=useState(''),[password,setPassword]=useState('');
 const [sent,setSent]=useState(false),[done,setDone]=useState(false),[busy,setBusy]=useState(false);
 const [error,setError]=useState(''),[notice,setNotice]=useState(''),[show,setShow]=useState(false);
 const running=useRef(false),emailInput=useRef<HTMLInputElement>(null);
 async function submit(action:'password-request'|'password-recover'){
  if(running.current||minimumLength===null)return;
  running.current=true;setBusy(true);setError('');setNotice('');
  try{
   const response=await fetch('/v1/auth/access/'+action,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(action==='password-request'?{email}:{email,code,password})});
   if(!response.ok)throw new Error(response.status===429?'Terlalu banyak percobaan. Tunggu sebentar.':response.status===503?'Layanan pemulihan belum tersedia. Coba kembali nanti.':'Kode tidak sesuai atau sudah kedaluwarsa. Periksa Email Anda.');
   if(action==='password-request'){setSent(true);setCode('');setNotice('Jika Email terdaftar dan akun aktif, kode pemulihan akan dikirim. Periksa kotak masuk dan spam.');}
   else{setDone(true);setPassword('');setCode('');setNotice('Password berhasil diperbarui. Silakan masuk kembali.');}
  }catch(cause){setError(cause instanceof Error?cause.message:'Koneksi terputus. Coba kembali.');}
  finally{running.current=false;setBusy(false);}
 }
 return <>
  <h2 id="login-title">Lupa Password?</h2>
  <p className={styles.description}>Gunakan Email akun Anda untuk menerima kode pemulihan.</p>
  {minimumLength===null&&<p role="alert" className={styles.error}>Layanan pemulihan belum tersedia.</p>}
  {!done&&<form onSubmit={event=>{event.preventDefault();void submit(sent?'password-recover':'password-request');}} aria-busy={busy}>
   <fieldset className={styles.fields} disabled={busy||minimumLength===null}>
    <legend className={styles.srOnly}>Pemulihan password</legend>
    <label htmlFor="recovery-email">Email</label>
    <input ref={emailInput} id="recovery-email" type="email" autoComplete="email" required value={email} onChange={e=>{setEmail(e.target.value);setSent(false);setCode('');setPassword('');}}/>
    {sent&&<>
     <label htmlFor="recovery-code">Kode pemulihan dari Email</label>
     <input id="recovery-code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={code} onChange={e=>setCode(e.target.value)}/>
     <label htmlFor="recovery-password">Password baru</label>
     <div className={styles.passwordField}>
      <input id="recovery-password" type={show?'text':'password'} autoComplete="new-password" minLength={minimumLength??undefined} maxLength={1024} required value={password} onChange={e=>setPassword(e.target.value)} aria-describedby="password-minimum"/>
      <button type="button" className={styles.reveal} aria-label={show?'Sembunyikan password':'Tampilkan password'} aria-pressed={show} onClick={()=>setShow(!show)}><span aria-hidden="true">{show?'◉':'◎'}</span></button>
     </div>
     <p id="password-minimum" className={styles.description}>Minimal {minimumLength} karakter.</p>
    </>}
    <button type="submit" className={styles.submit}>{busy?'Memproses…':sent?'Simpan Password Baru':'Kirim Email Pemulihan'}</button>
   </fieldset>
  </form>}
  {sent&&!done&&<button type="button" className={styles.textButton} disabled={busy} onClick={()=>{if(emailInput.current?.reportValidity())void submit('password-request');}}>Kirim ulang kode pemulihan</button>}
  <div className={styles.feedback}><p role="alert" className={styles.error} hidden={!error}>{error}</p><p role="status" className={styles.notice}>{notice}</p></div>
  <Link href="/login?switch=1" className={styles.returnLink}>{done?'Masuk dengan Password Baru':'Kembali ke Login'}</Link>
 </>;
}
