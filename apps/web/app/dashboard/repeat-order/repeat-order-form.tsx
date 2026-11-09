'use client';
import { useRef,useState } from 'react';
import type { FormEvent } from 'react';
import styles from '../../register/registration.module.css';

type Choice={pinId:string;pinTypeCode:string;pinTypeName:string;pinValueIdr:string;packageCode:string;packageName:string};
export default function RepeatOrderForm({initial}:{initial:{enabled:boolean;choices:Choice[]}}){
  const [choices,setChoices]=useState(initial.choices),[selected,setSelected]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const key=useRef<string|null>(null);
  const selectedChoice=choices.find(c=>`${c.pinId}:${c.packageCode}`===selected);
  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();if(!selectedChoice||busy||!initial.enabled)return;
    setBusy(true);setMessage('');key.current??=crypto.randomUUID();
    try{
      const response=await fetch('/v1/pin-repeat-orders',{method:'POST',credentials:'same-origin',
        headers:{'Content-Type':'application/json'},body:JSON.stringify({pinId:selectedChoice.pinId,
          packageCode:selectedChoice.packageCode,idempotencyKey:key.current})});
      if(!response.ok)throw new Error(response.status===503?'Repeat Order belum tersedia.':'PIN atau paket tidak lagi tersedia. Muat ulang pilihan.');
      const result=await response.json() as {orderId:string};
      setMessage(`Repeat Order #${result.orderId} berhasil. Pantau pengirimannya di Beranda.`);
      key.current=null;setSelected('');
      const updated=await fetch('/v1/pin-repeat-orders',{cache:'no-store'});
      if(updated.ok)setChoices(((await updated.json()) as {choices:Choice[]}).choices);
    }catch(error){setMessage(error instanceof Error?error.message:'Permintaan gagal. Coba lagi.');}
    finally{setBusy(false);}
  }
  return <form className={styles.form} onSubmit={submit}>
    <label>PIN dan Paket Produk<select required value={selected} onChange={e=>{setSelected(e.target.value);key.current=null;}} disabled={busy||!initial.enabled}>
      <option value=''>Pilih PIN dan paket yang sesuai</option>
      {choices.map(c=><option key={`${c.pinId}:${c.packageCode}`} value={`${c.pinId}:${c.packageCode}`}>
        {c.pinTypeName} · PIN #{c.pinId} · {c.packageName}
      </option>)}
    </select></label>
    <p>{initial.enabled?'PIN tidak ditagih ulang setelah digunakan.':'Repeat Order dengan PIN belum dibuka.'}</p>
    <button type='submit' disabled={busy||!selectedChoice||!initial.enabled}>{busy?'Memproses…':'Gunakan PIN'}</button>
    <p role='status' aria-live='polite'>{message}</p>
  </form>;
}
