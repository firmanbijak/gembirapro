import { headers } from 'next/headers';
import Link from 'next/link';
import HepiLogo from '../../../components/brand/hepi-logo';
import { getCrmRuntime } from '../../../lib/crm/environment';
import MemberCrm from './member-crm';
import base from '../dashboard.module.css';

export default async function CrmPage() {
  const cookie = (await headers()).get('cookie');
  const data = await (async () => { try { return await getCrmRuntime().service.read(cookie); } catch { return null; } })();
  if (data) return <MemberCrm initial={data}/>;
  return <main className={base.locked}><HepiLogo/><h1>CRM Member</h1><p>CRM memerlukan sesi member Aktif yang sah.</p><Link href='/dashboard'>Kembali ke Member Area</Link></main>;
}
