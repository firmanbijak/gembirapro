'use client';
import { useEffect,useRef,useState } from 'react';
import Link from 'next/link';
import MfaCheck from './mfa-check';
import styles from '../../app/login/login.module.css';
export default function AccountAccessControls({memberId}:{memberId?:string}){
 const [confirming,setConfirming]=useState(false),[issued,setIssued]=useState<{code:string;expires:number}|null>(null);
 const [email,setEmail]=useState(''),[code,setCode]=useState(''),[sent,setSent]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const [emailChanged,setEmailChanged]=useState(false);
 const lock=useRef(false);
 useEffect(()=>{if(!issued)return;const timer=setTimeout(()=>setIssued(null),Math.max(0,issued.expires-Date.now()));return()=>clearTimeout(timer);},[issued]);
 useEffect(()=>{
  const hide=()=>{if(document.visibilityState==='hidden')setIssued(null);};
  const leave=()=>setIssued(null);
  document.addEventListener('visibilitychange',hide);window.addEventListener('pagehide',leave);
  return()=>{document.removeEventListener('visibilitychange',hide);window.removeEventListener('pagehide',leave);};
 },[]);
 async function call(action:string,body:Record<string,string>){
  if(lock.current)return;lock.current=true;setBusy(true);setMessage('');
  try{
   const r=await fetch('/v1/auth/access/'+action,{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
   if(!r.ok)throw new Error(r.status===403?'Superadmin atau verifikasi keamanan tambahan diperlukan.':r.status===429?'Tunggu sebelum meminta kode baru.':r.status===401||r.status===422?'Sesi atau kode sudah tidak berlaku.':'Permintaan belum dapat diselesaikan. Periksa Email dan akses Anda.');
   const data=await r.json();
   if(action==='reset'){setIssued({code:data.code,expires:Date.now()+data.expiresIn*1000});setConfirming(false);}
   if(action==='email-request'){setSent(true);setMessage('Jika permintaan memenuhi syarat, kode verifikasi dikirim ke Email baru.');}
   if(action==='email-confirm'){setCode('');setSent(false);setEmailChanged(true);setMessage(memberId?'Email terverifikasi diperbarui; akses lama telah dicabut.':'Email terverifikasi diperbarui. Masuk kembali dengan Email baru.');}
  }catch(error){setMessage(error instanceof Error?error.message:'Layanan belum tersedia.');}finally{lock.current=false;setBusy(false);}
 }
 return <div style={{fontSize:16}}>
  {memberId&&<section aria-label="Pemulihan akses member"><h3>Reset Akses Login</h3><p>Pastikan Anda membantu pemilik akun yang benar. Sesi dan perangkat lama akan dicabut.</p>
   {!confirming&&!issued&&<button className={styles.textButton} type="button" disabled={busy} onClick={()=>setConfirming(true)}>Reset Akses Login</button>}
   {confirming&&<><p>Reset akses member ini sekarang?</p><button type="button" className={styles.submit} disabled={busy} onClick={()=>void call('reset',{memberId})}>Konfirmasi Reset Akses</button><button type="button" className={styles.textButton} onClick={()=>setConfirming(false)}>Batal reset</button></>}
   {issued&&<div role="status"><p>Kode sementara, ditampilkan satu kali. Sampaikan hanya kepada pemilik akun.</p><p style={{fontSize:28,letterSpacing:4,fontWeight:700}}>{issued.code}</p><p>Berlaku hingga {new Date(issued.expires).toLocaleTimeString('id-ID')}. Kebijakan MFA tetap berlaku.</p><button type="button" className={styles.textButton} onClick={()=>setIssued(null)}>Sembunyikan kode</button></div>}
  </section>}
  <details><summary className={styles.textButton}>{memberId?'Bantu koreksi Email':'Ubah Email login'}</summary>
   <p>Email baru wajib diverifikasi. Sesi dan kepercayaan perangkat lama tidak berlaku setelah perubahan.</p>
   <form onSubmit={e=>{e.preventDefault();void call('email-request',{memberId:memberId??'',email});}}><fieldset disabled={busy} className={styles.fields}><legend className={styles.srOnly}>Koreksi Email</legend>
    <label>Email baru<input type="email" required autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)}/></label><button type="submit" className={styles.submit}>Kirim verifikasi Email baru</button></fieldset></form>
   {sent&&<form onSubmit={e=>{e.preventDefault();void call('email-confirm',{memberId:memberId??'',code});}}><fieldset disabled={busy} className={styles.fields}><legend className={styles.srOnly}>Konfirmasi Email baru</legend>
    <label>Kode Email baru<input required pattern="[0-9]{6}" maxLength={6} inputMode="numeric" autoComplete="one-time-code" value={code} onChange={e=>setCode(e.target.value)}/></label><button type="submit" className={styles.submit}>Simpan Email terverifikasi</button></fieldset></form>}
  </details>
  <MfaCheck/><p role="status">{busy?'Memproses…':message}</p>
  {emailChanged&&!memberId&&<Link className={styles.returnLink} href="/login?switch=1&method=code">Masuk dengan Email baru</Link>}
 </div>;
}
