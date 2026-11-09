"use client";
import Link from 'next/link';
import { useRef,useState,type FormEvent } from "react";
import styles from "../../register/registration.module.css";

type ManagedDocument={id:string;title:string|null;body:string;version:string;privacy_title:string|null;privacy_body:string;
  privacy_version:string;source_ref:string;status:'Draft'|'Published';published_at:string|null};
export type ConfigurationView={documents:ManagedDocument[];
  settings:{consent_document_id:string;default_sponsor_code:string|null;payment_rule:string;enabled:boolean}|null;
  packages:{id:string;code:string;name:string}[];groups:{id:string;code:string;version:number;value_group_ref:string}[];
  mappings:{id:string;package_code:string;value_group_ref:string;enabled:boolean}[]};
export default function ConfigurationForm({initial}:{initial:ConfigurationView}){
  const [view,setView]=useState(initial);const [busy,setBusy]=useState(false);const [message,setMessage]=useState('');const lock=useRef(false);
  const [selected,setSelected]=useState<ManagedDocument|null>(null);
  const [documentStatus,setDocumentStatus]=useState<'Draft'|'Published'>('Draft');
  async function save(event:FormEvent<HTMLFormElement>,kind:string){
    event.preventDefault();if(lock.current)return;lock.current=true;setBusy(true);setMessage('');
    const form=event.currentTarget;const data=Object.fromEntries(new FormData(form));
    try{
      const response=await fetch('/v1/registration-configuration',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({...data,kind,...(kind==='consent'?{approved:data.approved==='on',...(selected?.status==='Draft'?{documentId:selected.id}:{})}:{enabled:data.enabled==='on'})})});
      if(!response.ok)throw new Error();
      const refreshed=await fetch('/v1/registration-configuration',{credentials:'same-origin',cache:'no-store'});
      if(!refreshed.ok){setMessage('Tersimpan. Muat ulang halaman; lakukan MFA ulang jika diperlukan.');return;}
      setView(await refreshed.json());form.reset();if(kind==='consent'){setSelected(null);setDocumentStatus('Draft');}setMessage('Perubahan tersimpan dan diaudit. Registrasi produksi tetap ditutup.');
    }catch{setMessage('Konfigurasi belum dapat dikonfirmasi tersimpan. Periksa isian, sesi Superadmin dan MFA segar sebelum mencoba kembali.');}
    finally{lock.current=false;setBusy(false);}
  }
  return <>
    <h2>Dokumen registrasi</h2>
    <p>Syarat Keanggotaan dan Kebijakan Privasi dikelola sebagai satu set versi yang berlaku saat registrasi. Draft tidak dapat dibaca publik.</p>
    {view.documents.length?<ul>{view.documents.map(d=><li key={d.id}>
      {d.title??'Dokumen tanpa judul'} · {d.version} / Privasi {d.privacy_version} · {d.status}
      {d.published_at&&<span> · Publikasi {new Date(d.published_at).toLocaleString('id-ID',{timeZone:'Asia/Jakarta'})} WIB</span>}
      <button type="button" disabled={busy} className={styles.secondary} onClick={()=>{setSelected(d);setDocumentStatus('Draft');setMessage('');}}>
        {d.status==='Draft'?'Edit Draft':'Salin ke versi baru'}
      </button>
    </li>)}</ul>:<p>Belum ada dokumen tersimpan.</p>}
    {selected&&<button className={styles.secondary} type="button" disabled={busy} onClick={()=>{setSelected(null);setDocumentStatus('Draft');}}>Dokumen baru</button>}
    <form key={selected?.id??'new-document'} className={styles.form} onSubmit={e=>void save(e,'consent')}><fieldset disabled={busy}>
      <h2>{selected?.status==='Draft'?'Edit Draft':'Versi dokumen baru'}</h2>
      <label>Judul Syarat Keanggotaan<input name="title" required maxLength={200} defaultValue={selected?.title??''} /></label>
      <label>Versi Syarat Keanggotaan<input name="version" required maxLength={100} readOnly={selected?.status==='Draft'} defaultValue={selected?.status==='Draft'?selected.version:''} /></label>
      <label>Isi Syarat Keanggotaan<textarea name="body" required maxLength={65536} rows={8} defaultValue={selected?.body??''} /></label>
      <label>Judul Kebijakan Privasi<input name="privacyTitle" required maxLength={200} defaultValue={selected?.privacy_title??''} /></label>
      <label>Versi Kebijakan Privasi<input name="privacyVersion" required maxLength={100} defaultValue={selected?.privacy_version??''} /></label>
      <label>Isi Kebijakan Privasi<textarea name="privacyBody" required maxLength={65536} rows={8} defaultValue={selected?.privacy_body??''} /></label>
      <label>Status<select name="status" value={documentStatus} onChange={e=>setDocumentStatus(e.target.value as 'Draft'|'Published')}>
        <option value="Draft">Draft</option><option value="Published">Published</option>
      </select></label>
      <label>Referensi pengesahan dokumen<input name="sourceRef" required={documentStatus==='Published'} maxLength={1000} defaultValue={selected?.source_ref??''} /></label>
      {documentStatus==='Published'&&<label className={styles.check}><input type="checkbox" name="approved" required />Saya memastikan kedua dokumen resmi ini telah disahkan sesuai referensi di atas.</label>}
      <label>Alasan perubahan<input name="reason" required maxLength={1000} /></label>
      <button>{documentStatus==='Published'?'Publikasikan versi dokumen':'Simpan Draft'}</button>
      <small>Dokumen Published tidak dapat ditimpa. Gunakan versi baru untuk perubahan berikutnya; versi pada registrasi lama tetap tersimpan.</small>
    </fieldset></form>
    <form key={view.settings?.consent_document_id??'new-settings'} className={styles.form} onSubmit={e=>void save(e,'settings')}><fieldset disabled={busy||!view.documents.some(d=>d.status==='Published')}>
      <h2>Publikasi & kebijakan</h2>
      <label>Versi dokumen<select name="documentId" required defaultValue={view.settings?.consent_document_id??''}><option value="" disabled>Pilih dokumen resmi</option>
        {view.documents.filter(d=>d.status==='Published').map(d=><option key={d.id} value={d.id}>{d.version} / Privasi {d.privacy_version}</option>)}</select></label>
      <label>Sponsor default<input name="defaultSponsorCode" defaultValue={view.settings?.default_sponsor_code??''} pattern="[Hh][Pp][0-9]{3,19}" /></label>
      <p>1 PIN yang pembayarannya sudah diverifikasi server berlaku untuk 1 Paket Produk yang sesuai. Tidak ada tagihan paket terpisah.</p>
      <label className={styles.check}><input name="enabled" type="checkbox" defaultChecked={view.settings?.enabled??false} />Gunakan set dokumen Published ini untuk registrasi</label>
      <small>Publikasi konfigurasi tidak membuka endpoint registrasi produksi.</small>
      <label>Alasan dan referensi keputusan<input name="reason" required maxLength={1000} /></label><button>Simpan versi yang berlaku</button>
    </fieldset></form>
    <p>Jenis PIN yang berlaku untuk Paket Produk dikelola di menu <Link href='/superadmin#catalog'>Paket Produk</Link>.</p>
    <p role="status" aria-live="polite">{busy?'Menyimpan…':message}</p>
  </>;
}
