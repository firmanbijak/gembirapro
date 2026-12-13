'use client';
import {useEffect,useState} from 'react';
import Link from 'next/link';
import {completeGoogleLogin} from '../../../lib/auth/google-navigation';

export default function GoogleCompletePage(){
  const [error,setError]=useState(false);
  useEffect(()=>{
    let active=true;
    void completeGoogleLogin(fetch,path=>{if(active)window.location.replace(path);}).catch(()=>{if(active)setError(true);});
    return()=>{active=false;};
  },[]);
  return <main style={{minHeight:'100svh',display:'grid',placeItems:'center',padding:24,background:'#f5f9ff',color:'#0b234a'}}>
    <div role="status">{error?<><p>Sesi belum dapat diverifikasi.</p><Link href="/login?switch=1">Kembali ke login</Link></>:<p>Menyiapkan dashboard Anda…</p>}</div>
  </main>;
}
