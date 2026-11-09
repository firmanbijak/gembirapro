'use client';
import { useEffect } from 'react';
// Routing hint only; the server still validates sponsor status at registration.
export default function ReferralMemory({code}:{code:string}){
 useEffect(()=>{if(/^HP[0-9]{3,19}$/i.test(code))try{sessionStorage.setItem('hepipro.referral',code.toUpperCase());}catch{/* Referral link remains usable. */}},[code]);
 return null;
}
