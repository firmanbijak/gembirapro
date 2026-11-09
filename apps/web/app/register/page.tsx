import type { Metadata } from "next";
import RegistrationForm from "./registration-form";

export const metadata:Metadata={title:"Daftar Member | HepiPro",robots:{index:false,follow:false},referrer:"no-referrer"};
export default async function RegisterPage({searchParams}:{searchParams:Promise<{ref?:string|string[]}>}){
  const {ref}=await searchParams;
  return <RegistrationForm referral={Array.isArray(ref)?"INVALID":ref??""} />;
}
