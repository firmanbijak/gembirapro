import { headers } from 'next/headers';
import Link from 'next/link';
import { getCrmProgramsRuntime } from '../../../lib/crm/environment';
import HepiLogo from '../../../components/brand/hepi-logo';
import ProgramEditor from './program-editor';
import base from '../../dashboard/dashboard.module.css';
export const metadata = { title: 'Materi & Jadwal CRM | HepiPro', robots: { index: false, follow: false } };
export default async function CrmProgramsPage() {
  const cookie = (await headers()).get('cookie');
  const data = await (async () => { try { return await getCrmProgramsRuntime().service.read(cookie); } catch { return null; } })();
  if (!data) return <main className={base.locked}><HepiLogo/><h1>Materi & Jadwal CRM</h1><p>Sesi Superadmin dan MFA segar diperlukan.</p><Link href='/superadmin'>Pusat Operasional</Link></main>;
  return <ProgramEditor initial={data}/>;
}
