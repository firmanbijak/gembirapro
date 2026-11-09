"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import MfaCheck from '../../components/auth/mfa-check';
import Image from "next/image";
import HepiLogo from "../../components/brand/hepi-logo";
import {registrationEmailWarning} from "../../lib/registration/email";
import type { FlowDraft } from "../../lib/registration/flow.ts";
import styles from "./registration.module.css";
import SmartAddress, {emptyAddress} from "../../components/addresses/smart-address";
import {formatAddress,validateAddressDetails,type AddressDetails} from "../../lib/addresses/service";

type Choices={sponsorCode:string;sponsorName:string|null;authenticated:boolean;ready:boolean;packages:{code:string;name:string}[];
  vouchers:{id:string;label:string;redeemCode?:string}[];consent:{version:string;text:string;privacyVersion?:string;privacyText?:string}|null;nextAfterId:string|null;authorized?:boolean;ownerName?:string|null};
const friendly=(status:number,code?:string)=>code==='SPONSOR_UNAVAILABLE'?"Referral tidak valid atau sponsor tidak Aktif.":
  code==='STALE_FLOW'?"Data atau sesi sudah berubah. Periksa data dan coba kembali.":
  code==='INVALID_ADDRESS'?"Periksa kelengkapan dan wilayah alamat Anda.":
  status===401?"Kode PIN tidak valid atau belum memenuhi syarat. Periksa kembali Kode PIN.":status===429?"Terlalu banyak percobaan. Tunggu sebelum mencoba lagi.":
  status===503?"Pendaftaran belum dibuka. Persyaratan server belum lengkap; belum ada PIN yang digunakan.":
  status===403?"Kode PIN atau sesi tidak dapat digunakan. Periksa status PIN Anda.":"Proses belum berhasil. Periksa isian dan status PIN.";

export default function RegistrationForm({mode="referral",referral=""}:{mode?:"referral"|"member";referral?:string}){
  const flowReferral=referral;
  const [emailWarning,setEmailWarning]=useState("");
  const submission=useRef<{signature:string;key:string}|null>(null);
  const [choices,setChoices]=useState<Choices|null>(null);
  const [step,setStep]=useState(0);
  const [busy,setBusy]=useState(false);
  const lock=useRef(false);
  const [message,setMessage]=useState("");
  const [loading,setLoading]=useState(true);
  const [memberCode,setMemberCode]=useState("");
  const [accountAccess,setAccountAccess]=useState("");
  const [redeemCode,setRedeemCode]=useState("");
  const [voucherId,setVoucherId]=useState("");
  const [voucherValid,setVoucherValid]=useState(false);
  const [checkingVoucher,setCheckingVoucher]=useState(false);
  const voucherRevision=useRef(0);
  const [address,setAddress]=useState<AddressDetails>(emptyAddress);
  const [editingAddress,setEditingAddress]=useState<AddressDetails>(emptyAddress);
  const [addressOpen,setAddressOpen]=useState(false);
  const [addressError,setAddressError]=useState('');
  const addressDialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const dialog=addressDialog.current;if(!dialog)return;
    if(addressOpen&&!dialog.open)dialog.showModal();else if(!addressOpen&&dialog.open)dialog.close();
  },[addressOpen]);
  function editAddress(){setEditingAddress(address);setAddressError('');setAddressOpen(true);}
  function saveAddress(){
    const controls=addressDialog.current?.querySelectorAll<HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement>('input,select,textarea');
    const invalid=controls&&Array.from(controls).find(control=>!control.checkValidity());
    if(invalid){invalid.reportValidity();return;}
    try{setAddress(validateAddressDetails(editingAddress));setAddressOpen(false);setMessage('');}
    catch{setAddressError('Lengkapi alamat dan wilayah sebelum menyimpan.');}
  }
  useEffect(()=>{
    const controller=new AbortController();
    const query=new URLSearchParams({mode,ref:referral});
    fetch(`/v1/registration-flow/choices?${query}`,{credentials:'same-origin',cache:'no-store',signal:controller.signal})
      .then(async response=>{const result=await response.json();if(!response.ok)throw new Error(friendly(response.status,result.error));setChoices(result);})
      .catch(error=>{if(!controller.signal.aborted)setMessage(error instanceof Error?error.message:"Layanan belum tersedia.");})
      .finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return ()=>controller.abort();
  },[mode,referral]);
  useEffect(()=>{
    if(step!==0||busy||voucherValid||!choices?.ready||redeemCode.length!==43)return;
    const controller=new AbortController();
    const revision=voucherRevision.current;
    const timer=setTimeout(async()=>{
      setCheckingVoucher(true);setMessage('');
      try{
        const response=await fetch('/v1/registration-flow/voucher-choices',{method:'POST',credentials:'same-origin',cache:'no-store',signal:controller.signal,
          headers:{'Content-Type':'application/json'},body:JSON.stringify({code:redeemCode,mode,ref:flowReferral})});
        const result=await response.json();
        if(controller.signal.aborted||revision!==voucherRevision.current)return;
        if(!response.ok){setVoucherValid(false);setMessage(friendly(response.status,result.error));return;}
        const checked=result as Choices;
        setChoices(previous=>({...checked,vouchers:previous?.authenticated?previous.vouchers:checked.vouchers}));
        setVoucherId(checked.vouchers[0]?.id??'');setVoucherValid(true);
      }catch{if(!controller.signal.aborted&&revision===voucherRevision.current){setVoucherValid(false);setMessage('PIN belum dapat diperiksa. Periksa koneksi dan kode PIN.');}}
      finally{if(!controller.signal.aborted&&revision===voucherRevision.current)setCheckingVoucher(false);}
    },300);
    return ()=>{clearTimeout(timer);controller.abort();};
  },[redeemCode,mode,flowReferral,choices?.ready,step,busy,voucherValid]);
  async function act(action:string,data:Record<string,unknown>,success:(result:Record<string,string>)=>void){
    if(lock.current)return;lock.current=true;setBusy(true);setMessage("");
    try{
      const response=await fetch(`/v1/registration-flow/${action}`,{method:'POST',credentials:'same-origin',cache:'no-store',
        headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
      const result=await response.json();if(!response.ok){setMessage(friendly(response.status,result.error));return;}
      success(result);
    }catch{setMessage("Koneksi terputus. Hasil belum dapat dipastikan; coba ulang tindakan yang sama setelah koneksi pulih.");}
    finally{lock.current=false;setBusy(false);}
  }
  async function more(){
    if(!choices?.nextAfterId||lock.current)return;lock.current=true;setBusy(true);
    try{
      const query=new URLSearchParams({mode,ref:flowReferral,after:choices.nextAfterId});
      const response=await fetch(`/v1/registration-flow/choices?${query}`,{credentials:'same-origin',cache:'no-store'});
      const result:Choices=await response.json();if(!response.ok)throw new Error();
      setChoices({...result,vouchers:[...choices.vouchers,...result.vouchers].filter((v,i,all)=>all.findIndex(x=>x.id===v.id)===i)});
    }catch{setMessage("Daftar PIN belum dapat dimuat. Periksa sesi dan koneksi.");}
    finally{lock.current=false;setBusy(false);}
  }
  function begin(event:FormEvent<HTMLFormElement>){
    event.preventDefault();const data=new FormData(event.currentTarget);
    try{validateAddressDetails(address);}catch{setMessage('Lengkapi alamat pengiriman terlebih dahulu.');editAddress();return;}
    const value:FlowDraft={mode,ref:flowReferral,voucherId:String(data.get('voucherId')),packageCode:String(data.get('packageCode')),
      email:String(data.get('email')),recipient:{name:String(data.get('name')),phone:String(data.get('phone')),address:formatAddress(address),addressDetails:address}};
    const warning=registrationEmailWarning(value.email);
    if(warning){setEmailWarning(warning);return;}
    const signature=JSON.stringify({draft:value,redeemCode});
    if(submission.current?.signature!==signature)submission.current={signature,key:crypto.randomUUID()};
    void act('submit',{draft:value,redeemCode,idempotencyKey:submission.current.key,accepted:true},result=>{
      setMemberCode(result.memberCode);setAccountAccess(result.accountAccess??'');setStep(3);
    });
  }
  return <main className={styles.page}><section className={styles.card} aria-labelledby="registration-title">
    <HepiLogo />
    <div className={styles.welcome}><div><h1 id="registration-title">{mode==='member'?"Daftarkan member baru":"Mulai perjalananmu di HepiPro"}</h1>
    <p className={styles.intro}>Pilih produk dan lengkapi data dalam satu alur.</p></div>
    <Image src="/brand/v2/mascot/hepi-menyambut.png" alt="" width={112} height={101} className={styles.mascot} /></div>
    <ol className={styles.steps} aria-label="Tahap pendaftaran">{['Data & produk','Alamat','Selesai'].map((title,i)=><li key={title} aria-current={(step===3?2:addressOpen?1:0)===i?'step':undefined}><span className={styles.stepNumber} aria-hidden="true">{i+1}</span><span>{title}</span></li>)}</ol>
    {choices?.authenticated&&step===0&&<MfaCheck/>}
    {choices && <p className={styles.sponsor}>Sponsor: <strong>{choices.sponsorName??'Nama sponsor belum tersedia'}</strong>{mode==='member'?' · akun Anda':''}</p>}
    {loading && <p role="status">Memeriksa sponsor dan pilihan pendaftaran…</p>}
    {choices&&!choices.ready&&<p className={styles.notice}>Pendaftaran belum dibuka. Persyaratan aktivasi masih disiapkan; PIN Anda belum digunakan.</p>}
    {step===0&&<div className={styles.form}><fieldset disabled={busy||loading}>
      <label>Kode PIN<input type="password" value={redeemCode} onChange={e=>{voucherRevision.current++;setRedeemCode(e.target.value.trim());setVoucherValid(false);setCheckingVoucher(false);setMessage("");}} required autoComplete="off" maxLength={43} /></label>
      {voucherValid&&<p>Sumber: <strong>{choices?.ownerName??'Nama belum tersedia'}</strong>.</p>}
    </fieldset></div>}
    {step===0&&<form onSubmit={begin} className={styles.form} autoComplete="off"><fieldset disabled={busy||checkingVoucher||loading}>
      <label>PIN Available<select aria-label="PIN Available" name="voucherId" required value={voucherId} onChange={e=>{setVoucherId(e.target.value);const selected=choices?.vouchers.find(v=>v.id===e.target.value);if(selected?.redeemCode){voucherRevision.current++;setRedeemCode(selected.redeemCode);setVoucherValid(false);setCheckingVoucher(false);}}}><option value="" disabled>Pilih PIN tervalidasi</option>
        {choices?.vouchers.map(v=><option key={v.id} value={v.id}>{v.label}</option>)}</select></label>
      {choices?.authenticated&&choices.vouchers.length===0&&<div className={styles.empty}><Image src="/brand/v2/mascot/hepi-empty-data.png" alt="" width={72} height={59} /><p>Belum ada PIN Available yang dapat digunakan dari akun Anda.</p></div>}
      {choices?.nextAfterId&&<button type="button" className={styles.secondary} onClick={()=>void more()}>Muat PIN berikutnya</button>}
      <label>Paket produk<select aria-label="Paket produk" name="packageCode" required defaultValue=""><option value="" disabled>Pilih paket produk</option>
        {choices?.packages.map(p=><option key={p.code} value={p.code}>{p.name}</option>)}</select></label>
      <h2>Calon member & penerima produk</h2>
      <label>Nama lengkap<input name="name" required maxLength={200} autoComplete="name" /></label>
      <div className={styles.row}><label>Email calon member<input name="email" aria-label="Email calon member" type="email" required maxLength={254} autoComplete="email" inputMode="email" autoCapitalize="none" spellCheck={false}
        aria-invalid={!!emailWarning} aria-describedby={emailWarning?'registration-email-warning':undefined}
        onChange={event=>{const warning=registrationEmailWarning(event.currentTarget.value);event.currentTarget.setCustomValidity(warning);if(emailWarning)setEmailWarning(warning);}}
        onBlur={event=>{const warning=registrationEmailWarning(event.currentTarget.value);event.currentTarget.setCustomValidity(warning);setEmailWarning(warning);}}
        onInvalid={event=>{const warning=registrationEmailWarning(event.currentTarget.value);event.currentTarget.setCustomValidity(warning);setEmailWarning(warning);}} />
        {emailWarning&&<small className={styles.fieldWarning} id="registration-email-warning" role="alert">{emailWarning}</small>}</label>
        <label>Nomor HP penerima<input name="phone" type="tel" required maxLength={100} autoComplete="tel" /></label></div>
      <div className={styles.addressSummary}>
        <h2>Alamat pengiriman</h2><p className={styles.address}>{address.street?formatAddress(address):'Pilih wilayah dan lengkapi alamat dalam satu popup.'}</p>
        <button type="button" className={styles.secondary} onClick={editAddress}>{address.street?'Ubah alamat':'Isi alamat'}</button>
      </div>
      <dialog ref={addressDialog} className={styles.addressDialog} aria-labelledby="address-title" onCancel={event=>{event.preventDefault();setAddressOpen(false);}}
        onKeyDown={event=>{if(event.key==='Enter'&&!event.defaultPrevented&&event.target instanceof HTMLInputElement){event.preventDefault();saveAddress();}}}>
        <div className={styles.dialogHeader}><h2 id="address-title">Alamat pengiriman</h2><button type="button" className={styles.secondary} onClick={()=>setAddressOpen(false)}>Tutup</button></div>
        {addressOpen&&<div className={styles.form}><SmartAddress value={editingAddress} onChange={setEditingAddress} rowClass={styles.row}/>
          {addressError&&<p role="alert">{addressError}</p>}
          <button type="button" onClick={saveAddress}>Gunakan alamat ini</button></div>}
      </dialog>
      <small>Produk dikirim ke penerima ini, bukan otomatis ke sponsor atau pemilik PIN.</small>
      <button disabled={!choices?.ready||!voucherValid||!choices?.consent} type="submit">Daftar &amp; Aktifkan</button>
      <small>Dengan menekan tombol di atas, Anda menyetujui <Link href="/syarat-keanggotaan" target="_blank" rel="noopener noreferrer">Syarat Keanggotaan</Link> serta telah membaca <Link href="/kebijakan-privasi" target="_blank" rel="noopener noreferrer">Kebijakan Privasi</Link>.</small>
    </fieldset></form>}
    {step===3&&<section><Image src="/brand/v2/mascot/hepi-sukses.png" alt="" width={90} height={103} /><h2>Member {memberCode} aktif</h2><p>PIN berhasil ditebus dan satu order pengiriman dibuat.</p>{accountAccess&&<><p>{accountAccess==='EMAIL_SENT'?'Kode login sekali pakai telah dikirim ke Email yang didaftarkan. Gunakan kode tersebut untuk memverifikasi Email dan masuk.':'Akun login sudah siap. Email belum dapat dikonfirmasi terkirim; gunakan Lupa Password / Kode Login jika diperlukan.'}</p><Link href="/login?switch=1&method=code">Masuk dengan kode Email</Link></>}
      <Link href={accountAccess?"/login?switch=1&method=code":"/dashboard"}>{accountAccess?"Masuk ke akun Anda":"Kembali ke Member Area"}</Link></section>}
    <p role="status" aria-live="polite" className={styles.message}>{busy?'Memproses…':checkingVoucher?'Memeriksa PIN…':message}</p>
  </section></main>;
}
