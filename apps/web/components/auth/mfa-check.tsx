'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import {completeGoogleLogin} from '../../lib/auth/google-navigation';
import styles from '../../app/login/login.module.css';
export default function MfaCheck({defaultOpen=false,refreshOnSuccess=false,redirectAfterLogin=false}:{defaultOpen?:boolean;refreshOnSuccess?:boolean;redirectAfterLogin?:boolean}){
 const router=useRouter();
 const [challenge,setChallenge]=useState(''),[code,setCode]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 async function call(path:string,body:Record<string,unknown>){
  setBusy(true);setMessage('');
  try{const r=await fetch('/v1/auth/mfa/'+path,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
   if(!r.ok)throw new Error(r.status===429?'Terlalu banyak percobaan. Tunggu sebentar sebelum mencoba lagi.':'Verifikasi belum berhasil. Periksa sesi atau kode Email.');
   const data=await r.json();if(path==='send'){setChallenge(data.challengeId);setMessage('Kode keamanan dikirim ke Email akun.');}
   else{
    if(data.state!=='ACTIVE')throw new Error('Verifikasi belum selesai. Silakan coba kembali.');
    if(redirectAfterLogin){await completeGoogleLogin(fetch,path=>window.location.replace(path));return;}
    setChallenge('');setCode('');setMessage('Verifikasi keamanan berhasil. Lanjutkan tindakan Anda.');
    if(refreshOnSuccess)router.refresh();
   }
  }catch(error){setMessage(error instanceof Error?error.message:'Verifikasi belum tersedia.');}finally{setBusy(false);}
 }
 return <details open={defaultOpen?true:undefined} style={{fontSize:16}}><summary className={styles.textButton}>Verifikasi keamanan tambahan</summary><p>Diperlukan untuk perubahan Email atau tindakan sensitif. Kode login bukan pengganti MFA.</p>
  {!challenge?<button type="button" disabled={busy} className={styles.textButton} onClick={()=>void call('send',{})}>Kirim kode keamanan</button>:
  <form onSubmit={event=>{event.preventDefault();void call('verify',{challengeId:challenge,code,rememberDevice:false});}}><fieldset className={styles.fields} disabled={busy}>
   <legend className={styles.srOnly}>Verifikasi MFA existing</legend><label>Kode keamanan<input inputMode="numeric" autoComplete="one-time-code" required pattern="[0-9]{6,10}" maxLength={10} value={code} onChange={e=>setCode(e.target.value)}/></label>
   <button type="submit" className={styles.submit}>Verifikasi keamanan</button>
   <button type="button" className={styles.textButton} onClick={()=>void call('send',{})}>Kirim ulang kode</button></fieldset></form>}
  <p role="status">{message}</p>
 </details>;
}
