'use client';
import {useEffect,useRef,useState} from 'react';
import styles from '../../app/login/login.module.css';
type State={recorded:boolean;maskedNik:string|null;identityVerified:false};
export default function MemberIdentity(){
 const [state,setState]=useState<State|null>(null),[nik,setNik]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const running=useRef(false);
 useEffect(()=>{const controller=new AbortController();
  fetch('/v1/member-profile/identity',{credentials:'same-origin',cache:'no-store',signal:controller.signal}).then(async r=>{
   if(!r.ok)throw Error(r.status===401?'Masuk terlebih dahulu untuk melengkapi NIK.':'Data profil belum dapat dimuat.');
   setState(await r.json());
  }).catch(e=>{if(!controller.signal.aborted)setError(e instanceof Error?e.message:'Data profil belum dapat dimuat.');});
  return ()=>controller.abort();
 },[]);
 async function save(){
  if(running.current)return;running.current=true;setBusy(true);setError('');
  try{
   const r=await fetch('/v1/member-profile/identity',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({nik})});
   if(!r.ok)throw Error(r.status===409?'NIK tidak dapat disimpan. Periksa data atau hubungi bantuan.':r.status===400?'NIK harus terdiri dari 16 angka.':'NIK belum dapat disimpan. Periksa sesi Anda.');
   const profile=await fetch('/v1/member-profile/identity',{credentials:'same-origin',cache:'no-store'});if(!profile.ok)throw Error('Muat ulang untuk memeriksa NIK tersimpan.');
   setState(await profile.json());setNik('');
  }catch(e){setError(e instanceof Error?e.message:'Koneksi terputus. Coba kembali.');}
  finally{running.current=false;setBusy(false);}
 }
 return <section aria-labelledby="identity-title" style={{marginTop:24}}>
  <h2 id="identity-title">NIK pemilik akun</h2>
  <p className={styles.description}>Lengkapi NIK setelah mendaftar. Nama orang boleh sama; satu NIK hanya untuk satu member.</p>
  {state?.recorded?<><p role="status"><strong>NIK tercatat</strong> · {state.maskedNik}</p><p className={styles.description}>Format dan keunikan telah diperiksa. Identitas belum diverifikasi resmi.</p></>:state&&<form onSubmit={e=>{e.preventDefault();void save();}} aria-busy={busy}>
   <fieldset className={styles.fields} disabled={busy}><legend className={styles.srOnly}>Lengkapi NIK</legend>
    <label htmlFor="profile-nik">NIK — wajib 16 angka</label>
    <input id="profile-nik" type="text" inputMode="numeric" autoComplete="off" pattern="[0-9]{16}" minLength={16} maxLength={16} required value={nik} onChange={e=>setNik(e.target.value)} aria-describedby="nik-note"/>
    <p id="nik-note" className={styles.description}>Periksa sebelum menyimpan. NIK tidak dapat diedit sendiri setelah tercatat.</p>
    <button type="submit" className={styles.submit}>{busy?'Menyimpan…':'Simpan NIK'}</button>
   </fieldset>
  </form>}
  {!state&&!error&&<p role="status">Memuat profil…</p>}
  <p role="alert" hidden={!error} className={styles.error}>{error}</p>
 </section>;
}
