'use client';

import { useEffect, useId, useRef, useState } from 'react';
import type { AddressDetails, RegionChoice } from '../../lib/addresses/service';

export const emptyAddress: AddressDetails = {street:'',houseNumber:'',rt:'',rw:'',village:'',district:'',regency:'',province:'',postalCode:'',regionCode:null,districtCode:null,regencyCode:null,provinceCode:null};

// Uses the surrounding form's existing labels, rows, fields and buttons.
export default function SmartAddress({value,onChange,rowClass}:{value:AddressDetails;onChange:(value:AddressDetails)=>void;rowClass:string}){
  const [query,setQuery]=useState('');
  const [regions,setRegions]=useState<RegionChoice[]>([]);
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  const [manual,setManual]=useState(false);
  const [suggestionsOpen,setSuggestionsOpen]=useState(false);
  const suggestionsId=useId();
  const suggestionsRef=useRef<HTMLSelectElement>(null);
  const lookupRevision=useRef(0);
  function update(key:keyof AddressDetails,text:string){onChange({...value,[key]:text});}
  useEffect(()=>{
    if(query.trim().length<3)return;
    const controller=new AbortController();
    const revision=lookupRevision.current;
    const timer=setTimeout(async()=>{
      setBusy(true);setMessage('');
      try{
        const response=await fetch('/v1/address-regions?'+new URLSearchParams({query}),{credentials:'omit',cache:'no-store',signal:controller.signal});
        if(!response.ok)throw new Error();
        const result=await response.json() as {regions:RegionChoice[]};
        if(controller.signal.aborted||revision!==lookupRevision.current)return;
        setRegions(result.regions);setSuggestionsOpen(result.regions.length>0);
        if(!result.regions.length)setMessage('Wilayah belum ditemukan. Perjelas pencarian atau isi manual.');
      }catch{if(!controller.signal.aborted&&revision===lookupRevision.current)setMessage('Pencarian belum tersedia. Anda dapat mengisi wilayah secara manual.');}
      finally{if(!controller.signal.aborted&&revision===lookupRevision.current)setBusy(false);}
    },300);
    return ()=>{clearTimeout(timer);controller.abort();};
  },[query]);
  function searchText(text:string){
    lookupRevision.current++;
    setQuery(text);setRegions([]);setSuggestionsOpen(false);setMessage('');setBusy(false);
    // Typing a different place must not silently retain the previous selection.
    if(value.regionCode!==null)onChange({...value,village:'',district:'',regency:'',province:'',postalCode:'',regionCode:null,districtCode:null,regencyCode:null,provinceCode:null});
  }
  function select(code:string){
    const region=regions.find(r=>r.regionCode===code);if(!region)return;
    const {postalCodes,...fields}=region;
    onChange({...value,...fields,postalCode:postalCodes.length===1?postalCodes[0]:''});setManual(false);setSuggestionsOpen(false);
  }
  const selected=regions.find(r=>r.regionCode===value.regionCode);
  return <>
    <label>Cari desa/kelurahan atau kode pos<input value={query} onChange={e=>searchText(e.target.value)} onFocus={()=>{if(regions.length)setSuggestionsOpen(true);}}
      role="combobox" aria-autocomplete="list" aria-expanded={suggestionsOpen} aria-controls={suggestionsId} aria-haspopup="listbox"
      onKeyDown={e=>{if(e.key==='Enter'||e.key==='ArrowDown'){e.preventDefault();suggestionsRef.current?.focus();}if(e.key==='Escape')setSuggestionsOpen(false);}}
      maxLength={100} autoComplete="off" /></label>
    <span role="status" aria-live="polite">{busy?'Mencari saran wilayah…':message}</span>
    {suggestionsOpen&&regions.length>0&&<label>Saran wilayah<select ref={suggestionsRef} id={suggestionsId} aria-label="Saran wilayah" size={Math.min(regions.length+1,5)} value={value.regionCode??''} onChange={e=>select(e.target.value)}><option value="" disabled>Pilih wilayah lengkap</option>
      {regions.map(r=><option key={r.regionCode} value={r.regionCode!}>{r.village} · {r.district} · {r.regency} · {r.province} · {r.postalCodes.join(', ')}</option>)}
    </select></label>}
    <button type="button" onClick={()=>{setManual(true);onChange({...value,regionCode:null,districtCode:null,regencyCode:null,provinceCode:null});}}>Wilayah tidak ditemukan? Isi manual</button>
    <label>Alamat lengkap / jalan<textarea name="address" required rows={4} maxLength={1000} autoComplete="street-address" value={value.street} onChange={e=>update('street',e.target.value)} /></label>
    <div className={rowClass}><label>Nomor rumah<input value={value.houseNumber} onChange={e=>update('houseNumber',e.target.value)} maxLength={200}/></label>
      <label>RT<input value={value.rt} onChange={e=>update('rt',e.target.value)} pattern="[0-9]{1,3}" maxLength={3} inputMode="numeric"/></label>
      <label>RW<input value={value.rw} onChange={e=>update('rw',e.target.value)} pattern="[0-9]{1,3}" maxLength={3} inputMode="numeric"/></label></div>
    <div className={rowClass}>{([['village','Desa/Kelurahan'],['district','Kecamatan'],['regency','Kabupaten/Kota'],['province','Provinsi']] as const).map(([key,label])=>
      <label key={key}>{label}<input required value={value[key]} onChange={e=>update(key,e.target.value)} readOnly={!manual&&value.regionCode!==null} maxLength={200}/></label>)}</div>
    <label>Kode pos{selected&&selected.postalCodes.length>1?<select aria-label="Kode pos" required value={value.postalCode} onChange={e=>update('postalCode',e.target.value)}>
      <option value="">Pilih kode pos</option>{selected.postalCodes.map(code=><option key={code}>{code}</option>)}</select>:
      <input required value={value.postalCode} onChange={e=>update('postalCode',e.target.value)} readOnly={!manual&&value.regionCode!==null} pattern="[1-9][0-9]{4}" maxLength={5} inputMode="numeric" autoComplete="postal-code"/>}</label>
    <small>Alamat ini sekaligus menjadi alamat pengiriman paket. Data manual tidak dianggap sebagai kode wilayah terverifikasi.</small>
  </>;
}
