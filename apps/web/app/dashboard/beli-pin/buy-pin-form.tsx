'use client';
import { useRef,useState,type FormEvent } from 'react';
import MfaCheck from '../../../components/auth/mfa-check';

type Offer={id:string;code:string;pinTypeName:string;pinValueIdr:string;voucherQuantity:number;
  minimumVouchers:number;grossTotalIdr:string;rebateIdr:string;payableTotalIdr:string};
type Bank={id:string;bankCode:string;bankName:string;accountNumber:string;holderName:string};
type Order={orderId:string;status:string;amountIdr:string;voucherQuantity:number;bank:Bank};
const money=(value:string)=>`Rp${new Intl.NumberFormat('id-ID').format(BigInt(value))}`;
export default function BuyPinForm({offers,banks}:{offers:Offer[];banks:Bank[]}){
  const [offerId,setOfferId]=useState(''),[bankId,setBankId]=useState(''),[order,setOrder]=useState<Order|null>(null);
  const [proof,setProof]=useState<File|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const key=useRef<string|null>(null),proofKey=useRef<string|null>(null);
  const chosen=offers.find(o=>o.id===offerId);
  async function createOrder(event:FormEvent<HTMLFormElement>){
    event.preventDefault();if(busy||!chosen||!bankId)return;
    setBusy(true);setMessage('');key.current??=crypto.randomUUID();
    try{
      const response=await fetch('/v1/voucher-orders',{method:'POST',credentials:'same-origin',
        headers:{'Content-Type':'application/json'},body:JSON.stringify({groupId:offerId,bankAccountId:bankId,idempotencyKey:key.current})});
      if(!response.ok)throw new Error('Order belum dapat dibuat. Periksa sesi, MFA dan penawaran yang berlaku.');
      setOrder(await response.json() as Order);key.current=null;
    }catch(error){setMessage(error instanceof Error?error.message:'Order belum dapat dibuat.');}
    finally{setBusy(false);}
  }
  async function uploadProof(event:FormEvent<HTMLFormElement>){
    event.preventDefault();if(busy||!proof||!order)return;
    if(proof.size>5*1024*1024||!['image/jpeg','image/png'].includes(proof.type)){
      setMessage('Gunakan foto JPG/PNG maksimal 5 MB.');return;
    }
    setBusy(true);setMessage('');proofKey.current??=crypto.randomUUID();
    try{
      const response=await fetch(`/v1/voucher-orders/${order.orderId}/payment-proof`,{method:'POST',credentials:'same-origin',
        headers:{'Content-Type':proof.type,'Idempotency-Key':proofKey.current},body:proof});
      if(!response.ok)throw new Error('Bukti belum tersimpan. Coba lagi dengan berkas yang sama.');
      const refreshed=await fetch(`/v1/voucher-orders/${order.orderId}`,{cache:'no-store'});
      if(refreshed.ok)setOrder(await refreshed.json() as Order);
      setMessage('Bukti diterima. Pembayaran menunggu pencocokan mutasi oleh Superadmin.');proofKey.current=null;
    }catch(error){setMessage(error instanceof Error?error.message:'Bukti belum dapat dikirim.');}
    finally{setBusy(false);}
  }
  if(!offers.length||!banks.length)return <p>Belum ada {offers.length?'rekening resmi aktif':'Harga & Rabat PIN resmi'} untuk pembelian PIN.</p>;
  return <div>
    <MfaCheck/>
    {!order?<form onSubmit={createOrder}>
      <label>Jenis PIN dan penawaran<select required value={offerId} onChange={e=>setOfferId(e.target.value)} disabled={busy}>
        <option value=''>Pilih penawaran</option>{offers.map(o=><option key={o.id} value={o.id}>{o.pinTypeName} · {o.voucherQuantity} PIN · {money(o.payableTotalIdr)}</option>)}
      </select></label>
      {chosen&&<p>Nilai per PIN {money(chosen.pinValueIdr)} · Minimal {chosen.minimumVouchers} PIN · Harga {money(chosen.grossTotalIdr)} · Rabat {money(chosen.rebateIdr)}.</p>}
      <label>Rekening perusahaan<select required value={bankId} onChange={e=>setBankId(e.target.value)} disabled={busy}>
        <option value=''>Pilih rekening resmi</option>{banks.map(b=><option key={b.id} value={b.id}>{b.bankName} · {b.holderName}</option>)}
      </select></label>
      <button disabled={busy||!chosen||!bankId}>{busy?'Memproses…':'Buat order Beli PIN'}</button>
    </form>:<section>
      <h2>Order #{order.orderId}</h2><p>{order.status} · {order.voucherQuantity} PIN · <b>{money(order.amountIdr)}</b></p>
      <p>Transfer ke {order.bank.bankName} ({order.bank.bankCode}) atas nama {order.bank.holderName}: <b>{order.bank.accountNumber}</b>.</p>
      {order.status==='Menunggu Pembayaran'&&<form onSubmit={uploadProof}>
        <label>Bukti transfer JPG/PNG, maksimal 5 MB<input type='file' accept='image/jpeg,image/png' required onChange={e=>setProof(e.target.files?.[0]??null)}/></label>
        <button disabled={busy||!proof}>{busy?'Mengirim…':'Kirim bukti pembayaran'}</button>
      </form>}
      <p>PIN baru diterbitkan setelah Superadmin mencocokkan mutasi rekening resmi.</p>
    </section>}
    <p role='status' aria-live='polite'>{message}</p>
  </div>;
}
