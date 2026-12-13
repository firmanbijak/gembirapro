import type { Metadata } from 'next';
import AuthShell from './auth-shell';
import LoginForm from './login-form';
export const metadata:Metadata={title:'Masuk — HepiPro',description:'Masuk ke akun HepiPro Anda.',robots:{index:false,follow:false}};
export default async function LoginPage({searchParams}:{searchParams:Promise<{switch?:string;method?:string;ref?:string}>}){
 const query=await searchParams;
 return <AuthShell mobileLogin><LoginForm switchAccount={query.switch==='1'} initialMethod={query.method==='code'?'CODE':'PASSWORD'} referral={query.ref?(/^HP[0-9]{3,19}$/i.test(query.ref)?query.ref.toUpperCase():'INVALID'):''}/></AuthShell>;
}
