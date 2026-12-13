'use client';
import {useEffect,useState} from 'react';
import styles from '../../app/login/login.module.css';
import googleStyles from './google-controls.module.css';
type Settings={version:string|null;clientId:string;enabled:boolean;hasSecret:boolean;redirectUri:string};
export default function GoogleControls({mode}:{mode:'login'|'link'|'settings'}){
  const [available,setAvailable]=useState(false),[settings,setSettings]=useState<Settings|null>(null);
  const [linked,setLinked]=useState(false),[password,setPassword]=useState(''),[secret,setSecret]=useState('');
  const [busy,setBusy]=useState(false),[message,setMessage]=useState('');
  useEffect(()=>{
    const controller=new AbortController();
    const action=mode==='login'?'status':mode==='link'?'linked':'settings';
    fetch('/v1/auth/google/'+action,{signal:controller.signal,cache:'no-store'}).then(async r=>{
      if(!r.ok)return;const data=await r.json();
      if(mode==='login'){
        const result=new URL(window.location.href).searchParams.get('google');
        if(result==='link-required')setMessage('Google ini belum dapat masuk. Gunakan Email Google yang sama dengan akun HepiPro aktif Anda, atau masuk seperti biasa dan tautkan Google melalui Akun Saya.');
        else if(result==='failed')setMessage('Login Google belum berhasil. Coba kembali atau masuk dengan akun HepiPro Anda.');
      }
      if(mode==='settings')setSettings(data);else if(mode==='link')setLinked(data.linked);else setAvailable(data.enabled);
    }).catch(()=>{});return()=>controller.abort();
  },[mode]);
  async function call(action:string,body:Record<string,unknown>){
    if(busy)return;setBusy(true);setMessage('');
    try{
      const r=await fetch('/v1/auth/google/'+action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),credentials:'same-origin'});
      if(!r.ok)throw new Error(r.status===403?'Verifikasi keamanan tambahan diperlukan.':r.status===401?'Kata sandi atau sesi tidak berlaku.':'Permintaan Google belum dapat diselesaikan.');
      const data=await r.json();setPassword('');setSecret('');
      if(data.url){window.location.assign(data.url);return;}
      if(action==='unlink')setLinked(false);
      if(action==='settings'){
        const read=await fetch('/v1/auth/google/settings',{cache:'no-store'});
        if(read.ok)setSettings(await read.json());
      }
      setMessage('Perubahan tersimpan.');
    }catch(error){setMessage(error instanceof Error?error.message:'Layanan belum tersedia.');}
    finally{setPassword('');setSecret('');setBusy(false);}
  }
  if(mode==='login')return <div className={googleStyles.loginOption}>{available&&<><div className={googleStyles.separator} aria-hidden="true">atau</div><button className={googleStyles.googleButton} disabled={busy} type="button" onClick={()=>void call('start',{})}>
    {/* Official Google brand asset, hosted locally without third-party requests. */}
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img className={googleStyles.googleLogo} src="/brand/google/g-logo.png" width={20} height={20} alt="" aria-hidden="true"/>
    <span>Masuk dengan Google</span></button></>}{message&&<p className={googleStyles.feedback} role="status">{message}</p>}</div>;
  if(mode==='settings')return settings?<form onSubmit={event=>{event.preventDefault();void call('settings',{version:settings.version,clientId:settings.clientId,clientSecret:secret,enabled:settings.enabled});}}>
    <fieldset disabled={busy} className={styles.fields}><legend>Google OAuth</legend>
      <label>Client ID<input value={settings.clientId} required maxLength={300} onChange={e=>setSettings({...settings,clientId:e.target.value})}/></label>
      <label>Client Secret<input type="password" autoComplete="new-password" value={secret} required={!settings.hasSecret} maxLength={2048} onChange={e=>setSecret(e.target.value)}/></label>
      {settings.hasSecret&&<p>Secret tersimpan: ••••••••. Kosongkan untuk mempertahankan.</p>}
      <label>Callback URL<input readOnly value={settings.redirectUri}/></label>
      <label><input type="checkbox" checked={settings.enabled} onChange={e=>setSettings({...settings,enabled:e.target.checked})}/> Aktifkan Login Google</label>
      <button className={styles.submit}>Simpan pengaturan</button>
    </fieldset><p role="status">{message}</p></form>:<p>Pengaturan memerlukan sesi Superadmin, MFA segar, dan konfigurasi server Google OAuth.</p>;
  return <section><h2>Login dengan Google</h2><p>{linked?'Google sudah ditautkan.':'Email Gmail atau Google Workspace yang sama ditautkan otomatis saat login Google. Anda juga dapat menautkan Google secara manual di sini.'}</p>
    <form onSubmit={e=>{e.preventDefault();void call(linked?'unlink':'link',{password});}}><fieldset disabled={busy} className={styles.fields}>
      <label>Kata sandi akun HepiPro<input type="password" required autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)}/></label>
      <button className={styles.textButton}>{linked?'Lepaskan Google':'Tautkan Google'}</button></fieldset></form><p role="status">{message}</p></section>;
}
