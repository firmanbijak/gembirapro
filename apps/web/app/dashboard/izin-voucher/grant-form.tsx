"use client";
import { useState,type FormEvent } from "react";
import styles from "../../register/registration.module.css";
type Voucher={id:string;label:string};
type Grant={id:string;voucher_id:string;status:string;expires_at:string};
export default function GrantForm({vouchers,initialGrants}:{vouchers:Voucher[];initialGrants:Grant[]}){
  const [busy,setBusy]=useState(false);const [message,setMessage]=useState('');const [url,setUrl]=useState('');const [grants,setGrants]=useState(initialGrants);
  async function submit(event:FormEvent<HTMLFormElement>){event.preventDefault();const data=new FormData(event.currentTarget);
    await mutate({action:'create',voucherId:data.get('voucherId'),email:data.get('email')});}
  async function mutate(value:unknown){
    if(busy)return;setBusy(true);setMessage('');setUrl('');
    try{const response=await fetch('/v1/registration-voucher-grants',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(value)});
      if(!response.ok)throw new Error();const result=await response.json();if(result.url)setUrl(result.url);
      const refreshed=await fetch('/v1/registration-voucher-grants',{credentials:'same-origin',cache:'no-store'});
      if(refreshed.ok)setGrants(await refreshed.json());
      setMessage(result.url?'Izin dibuat. Bagikan tautan secara privat hanya kepada calon member yang Email-nya Anda tentukan.':'Pencabutan diproses.');
    }catch{setMessage('Izin belum dapat dikonfirmasi. Periksa sesi, kepemilikan PIN dan koneksi.');}finally{setBusy(false);}
  }
  return <><form onSubmit={submit} className={styles.form} autoComplete="off"><fieldset disabled={busy}>
    <label>PIN Available<select name="voucherId" required defaultValue=""><option value="" disabled>Pilih PIN milik Anda</option>{vouchers.map(v=><option key={v.id} value={v.id}>{v.label}</option>)}</select></label>
    <label>Email calon member<input name="email" type="email" required maxLength={254} /></label>
    <button disabled={!vouchers.length}>Buat izin penggunaan PIN</button>
    <small>Izin baru mencabut izin sebelumnya untuk PIN yang sama. Transfer PIN membatalkan hak pemilik lama. Izin bukan bukti pembayaran atau persetujuan calon member.</small>
  </fieldset></form>
  {url&&<label className={styles.form}>Tautan privat izin PIN<textarea readOnly rows={4} value={url} onFocus={event=>event.currentTarget.select()} /></label>}
  <p role="status" aria-live="polite">{message}</p><h2>Histori izin</h2>
  {grants.length?<ul>{grants.map(g=><li key={g.id}>PIN #{g.voucher_id} · {g.status}{g.status==='Available'&&<button className={styles.secondary} disabled={busy} onClick={()=>void mutate({action:'revoke',id:g.id})}>Cabut izin</button>}</li>)}</ul>:<p>Belum ada izin.</p>}
  </>;
}
