import type { Metadata } from 'next';
import AuthShell from '../login/auth-shell';
import ActivationForm from './activation-form';
export const metadata:Metadata={title:'Aktivasi Akun — HepiPro',robots:{index:false,follow:false},referrer:'no-referrer'};
export const dynamic='force-dynamic';
export default function ActivationPage(){
 const configured=Number(process.env.HEPIPRO_PASSWORD_MIN_LENGTH);
 const minimum=Number.isSafeInteger(configured)&&configured>0&&configured<=1024?configured:null;
 return <AuthShell headingId="activation-title" newMember><ActivationForm minimumLength={minimum}/></AuthShell>;
}
