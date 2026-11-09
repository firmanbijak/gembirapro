import { headers } from "next/headers";
import { getPool } from "../../../lib/member-api/postgres.ts";
import { getLoginRuntime } from "../../../lib/auth/environment.ts";
import { getVoucherPurchaseRuntime } from "../../../lib/vouchers/purchase-environment.ts";
import { createVoucherGrantService } from "../../../lib/registration/voucher-grants.ts";
import GrantForm from "./grant-form";
import HepiLogo from "../../../components/brand/hepi-logo";
import styles from "../../register/registration.module.css";
export const metadata={title:'Izin PIN | HepiPro',robots:{index:false,follow:false},referrer:'no-referrer' as const};
export default async function VoucherGrants(){
  const cookie=(await headers()).get('cookie');
  const data=await (async()=>{try{
    const auth=getLoginRuntime().service;const wallet=await getVoucherPurchaseRuntime().wallet(cookie,{limit:100});
    const grants=await createVoucherGrantService({pool:getPool(),auth,secret:process.env.HEPIPRO_AUTH_SECRET??'',
      lifetimeSeconds:Number(process.env.HEPIPRO_VERIFICATION_PROCESS_SECONDS)}).list(cookie);
    return {vouchers:wallet.vouchers.filter(v=>v.status==='Available'&&v.code).map(v=>({id:v.voucherId,label:`PIN ••••${v.code!.slice(-4)}`})),grants};
  }catch{return null;}})();
  return <main className={styles.page}><section className={styles.card}><HepiLogo /><h1>Izin PIN untuk calon member</h1>
    {data?<GrantForm vouchers={data.vouchers} initialGrants={data.grants} />:<p>Masuk sebagai pemilik PIN yang sah. Layanan izin juga memerlukan schema database yang tersedia.</p>}
  </section></main>;
}
