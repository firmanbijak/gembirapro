import type { Metadata } from 'next';
import AuthShell from '../login/auth-shell';
import RecoveryForm from './recovery-form';
export const dynamic='force-dynamic';
export const metadata:Metadata={title:'Lupa Password — HepiPro',robots:{index:false,follow:false}};
export default function ForgotPasswordPage(){
 const value=Number(process.env.HEPIPRO_PASSWORD_MIN_LENGTH);
 const minimum=Number.isSafeInteger(value)&&value>0&&value<=1024?value:null;
 return <AuthShell><RecoveryForm minimumLength={minimum}/></AuthShell>;
}
