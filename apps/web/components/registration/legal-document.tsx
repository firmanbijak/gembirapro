import { getPool } from "../../lib/member-api/postgres.ts";
import HepiLogo from "../brand/hepi-logo";
import styles from "../../app/register/registration.module.css";
import { readPublishedRegistrationDocument } from "../../lib/registration/configuration.ts";

export default async function LegalDocument({kind}:{kind:'terms'|'privacy'}){
  const document=await (async()=>{
    try{return await readPublishedRegistrationDocument(getPool());}
    catch{return null;}
  })();
  return <main className={styles.page}><article className={styles.card}><HepiLogo />
    <h1>{document?(kind==='terms'?document.title:document.privacy_title):(kind==='terms'?'Syarat Keanggotaan':'Kebijakan Privasi')}</h1>
    {document?<><p>Versi {kind==='terms'?document.version:document.privacy_version} · Diterbitkan <time dateTime={document.published_at.toISOString()}>{document.published_at.toISOString().slice(0,10)}</time></p>
      <div className={styles.address}>{kind==='terms'?document.body:document.privacy_body}</div></>:
      <p>Dokumen resmi belum tersedia atau belum disahkan. Pendaftaran belum dapat diaktifkan.</p>}
  </article></main>;
}
