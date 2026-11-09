'use client';
import type { FormEvent } from 'react';
import type { OperationsView } from '../../lib/superadmin/service';
import base from '../dashboard/dashboard.module.css';
import css from './operations.module.css';

type Save=(input:Record<string,unknown>)=>Promise<boolean>;
const form=(event:FormEvent<HTMLFormElement>)=>{event.preventDefault();return new FormData(event.currentTarget);};
const value=(data:FormData,key:string)=>String(data.get(key)??'');
const money=(amount:string)=>'Rp'+new Intl.NumberFormat('id-ID').format(BigInt(amount));
export default function PinSettings({view,busy,save}:{view:OperationsView;busy:boolean;save:Save}){
  return <>
    <details className={css.disclosure}><summary>Jenis PIN</summary>
      <p>Nilai yang tersimpan pada PIN terbitan lama tetap mengikuti versi saat dibeli.</p>
      <ul className={css.list}>{view.pinTypes.map(t=><li key={t.code}>{t.code} · {t.name} · {money(t.value_idr)} · {t.enabled?'Aktif':'Nonaktif'} · v{t.version}</li>)}</ul>
      <form className={css.form} onSubmit={e=>{const d=form(e);void save({action:'pinType',code:value(d,'code'),name:value(d,'name'),valueIdr:value(d,'amount'),enabled:d.get('enabled')==='on',reason:value(d,'reason')});}}>
        <label>Kode Jenis PIN<input name='code' required maxLength={100} pattern='[A-Za-z0-9._:-]+' /></label>
        <label>Nama Jenis PIN<input name='name' required maxLength={200}/></label>
        <label>Nilai PIN (Rupiah)<input name='amount' required inputMode='numeric' pattern='[1-9][0-9]*'/></label>
        <label className={css.check}><input type='checkbox' name='enabled'/>Jenis PIN aktif</label>
        <label>Alasan perubahan<textarea name='reason' required maxLength={1000}/></label>
        <button className={base.primary} disabled={busy}>Simpan versi Jenis PIN</button>
      </form>
    </details>
    <details className={css.disclosure}><summary>SKU, isi dan nilai Paket Produk</summary>
      <ul className={css.list}>{view.packageSpecs.map(s=><li key={s.package_id}>{view.packages.find(p=>p.id===s.package_id)?.name??s.package_id} · {s.sku_ref} · {money(s.value_idr)} · v{s.version}</li>)}</ul>
      <form className={css.form} onSubmit={e=>{const d=form(e);void save({action:'packageSpec',packageId:value(d,'packageId'),skuRef:value(d,'skuRef'),contents:value(d,'contents'),valueIdr:value(d,'amount'),productType:value(d,'productType'),reason:value(d,'reason')});}}>
        <label>Paket Produk<select name='packageId' required defaultValue=''><option value='' disabled>Pilih paket</option>{view.packages.map(p=><option value={p.id} key={p.id}>{p.code} · {p.name} · {p.kind==='RO'?'Repeat Order':'Registrasi'}</option>)}</select></label>
        <label>SKU resmi<input name='skuRef' required maxLength={200}/></label>
        <label>Isi paket<textarea name='contents' required maxLength={4000}/></label>
        <label>Nilai produk (Rupiah)<input name='amount' required inputMode='numeric' pattern='[1-9][0-9]*'/></label>
        <label>Jenis produk<select name='productType'><option value='PHYSICAL'>Fisik</option><option value='DIGITAL'>Digital</option></select></label>
        <label>Alasan perubahan<textarea name='reason' required maxLength={1000}/></label>
        <button className={base.primary} disabled={busy}>Simpan versi Paket Produk</button>
      </form>
    </details>
    <details className={css.disclosure}><summary>Jenis PIN yang berlaku untuk Paket Produk</summary>
      <p>Nilai Paket Produk harus sama dengan nilai Jenis PIN. Setiap penggunaan mengikuti status kesesuaian terbaru.</p>
      <ul className={css.list}>{view.mappings.map(m=><li key={`reg-${m.id}`}>Registrasi: {view.packages.find(p=>p.id===m.package_id)?.name} · {m.value_group_ref} · {m.enabled?'Aktif':'Nonaktif'}</li>)}
        {view.roLinks.map(m=><li key={`ro-${m.id}`}>Repeat Order: {view.packages.find(p=>p.id===m.package_id)?.name} · {m.pin_type_code} · {m.enabled?'Aktif':'Nonaktif'}</li>)}</ul>
      <form className={css.form} onSubmit={e=>{const d=form(e);const kind=value(d,'kind');void save({action:kind==='RO'?'roPinPackage':'pinMapping',pinTypeCode:value(d,'pinTypeCode'),packageId:value(d,'packageId'),enabled:d.get('enabled')==='on',reason:value(d,'reason')});}}>
        <label>Penggunaan<select name='kind'><option value='REGISTRATION'>Registrasi Member</option><option value='RO'>Repeat Order</option></select></label>
        <label>Jenis PIN<select name='pinTypeCode' required defaultValue=''><option value='' disabled>Pilih Jenis PIN</option>{view.pinTypes.filter(t=>t.enabled).map(t=><option value={t.code} key={t.code}>{t.name} · {money(t.value_idr)}</option>)}</select></label>
        <label>Paket Produk<select name='packageId' required defaultValue=''><option value='' disabled>Pilih paket sesuai penggunaan</option>{view.packages.map(p=><option value={p.id} key={p.id}>{p.name} · {p.kind==='RO'?'Repeat Order':'Registrasi'}</option>)}</select></label>
        <label className={css.check}><input type='checkbox' name='enabled'/>Berlaku</label>
        <label>Alasan perubahan<textarea name='reason' required maxLength={1000}/></label>
        <button className={base.primary} disabled={busy}>Simpan kesesuaian</button>
      </form>
    </details>
  </>;
}
