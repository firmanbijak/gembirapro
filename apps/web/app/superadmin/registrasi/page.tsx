import { headers } from "next/headers";
import { getPool } from "../../../lib/member-api/postgres.ts";
import { getLoginRuntime } from "../../../lib/auth/environment.ts";
import { createRegistrationConfiguration } from "../../../lib/registration/configuration.ts";
import HepiLogo from "../../../components/brand/hepi-logo";
import ConfigurationForm from "./configuration-form";
import styles from "../../register/registration.module.css";

export const metadata={title:'Konfigurasi Registrasi | HepiPro',robots:{index:false,follow:false}};
export default async function RegistrationConfiguration(){
  const cookie=(await headers()).get('cookie');
  const view=await (async()=>{try{return await createRegistrationConfiguration(getPool(),getLoginRuntime().service).read(cookie);}catch{return null;}})();
  return <main className={styles.page}><section className={styles.card}><HepiLogo /><h1>Konfigurasi registrasi</h1>
    {view?<ConfigurationForm initial={view} />:<p>Sesi Superadmin, MFA segar dan database konfigurasi diperlukan.</p>}
  </section></main>;
}
