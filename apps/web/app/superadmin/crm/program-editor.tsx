'use client';
import { useRef, useState } from 'react';
import Link from 'next/link';
import HepiLogo from '../../../components/brand/hepi-logo';
import { journeyLabels, supportKinds, stages, stageLabels, type DailyStep, type LeadStage } from '../../../lib/crm/contracts';
import type { DailyProgram } from '../../../lib/crm/programs';
import type { ReminderSettings } from '../../../lib/crm/reminder-policy';
import ReminderSettingsForm from './reminder-settings';
import base from '../../dashboard/dashboard.module.css';
import css from '../../dashboard/crm/crm.module.css';
type Data = { programs: DailyProgram[]; reminderSettings: ReminderSettings | null };
export default function ProgramEditor({ initial }: { initial: Data }) {
  const [data, setData] = useState(initial), [stage, setStage] = useState<LeadStage>('PROSPECT');
  const [busy, setBusy] = useState(false), [message, setMessage] = useState(''), [locked, setLocked] = useState(false);
  const attempt = useRef<{ payload: string; key: string } | null>(null);
  const current = data.programs.find(p => p.stage === stage);
  async function save(input: Record<string, unknown>) {
    setBusy(true); setMessage('');
    const payload = JSON.stringify(input), key = attempt.current?.payload === payload ? attempt.current.key : crypto.randomUUID();
    attempt.current = { payload, key };
    try {
      const response = await fetch('/v1/crm/programs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...input, idempotencyKey: key }) });
      if (response.status === 401 || response.status === 403) setLocked(true);
      if (!response.ok) throw new Error(response.status === 409 ? 'Versi berubah. Muat ulang sebelum menyimpan.' : 'Perubahan ditolak. Periksa isian, sesi dan MFA.');
      attempt.current = null; setMessage('Materi dan jadwal tersimpan. Perubahan tercatat dalam audit versi.');
      const fresh = await fetch('/v1/crm/programs', { cache: 'no-store' });
      if (!fresh.ok) throw new Error('Tersimpan. Muat ulang untuk melihat versi terbaru.');
      setData(await fresh.json());
    } catch (error) { setMessage((error as Error).message); } finally { setBusy(false); }
  }
  if (locked) return <main className={base.locked}><HepiLogo/><h1>Akses CRM terkunci</h1><p>Masuk sebagai Superadmin dan verifikasi MFA kembali.</p></main>;
  return <div className={base.shell}><aside className={base.sidebar}><HepiLogo/><p className={base.navLabel}>SUPERADMIN</p><nav><Link href='/superadmin'>Pusat Operasional</Link><Link href='/superadmin/crm' aria-current='page'>Materi & jadwal CRM</Link></nav></aside>
    <main className={base.main}><header className={base.top}><div><p className={base.eyebrow}>PROSPECTING → INVITING → PRESENTING → FOLLOW-UP → CLOSING → DUPLICATION</p><h1>Materi & Jadwal CRM</h1></div></header>
      <section className={base.card}><h2>Follow-up harian</h2><p>Member melihat satu aktivitas per prospek per hari. Materi disiapkan untuk dikirim manual setelah meninjau izin penerima. Pesan otomatis ke prospek tetap nonaktif.</p>
        <div className={css.form}><label>Tahap materi<select aria-label='Tahap materi' disabled={busy} value={stage} onChange={e => setStage(e.target.value as typeof stage)}>{stages.map(s => <option key={s} value={s}>{journeyLabels[s]} · {stageLabels[s]}</option>)}</select></label></div>
        <p role='status' className={base.message}>{message}</p>
        <Editor key={current?.id ?? stage} current={current} stage={stage} busy={busy} save={save}/>
      </section>
      <ReminderSettingsForm key={data.reminderSettings?.id ?? 'new-reminder'} current={data.reminderSettings} busy={busy} save={save}/>
      <section className={base.card}><h2>Versi & audit terakhir</h2>{data.programs.length ? <ul className={css.timeline}>{data.programs.map(p => <li key={p.id}><b>{stageLabels[p.stage]} · v{p.version} · {p.enabled ? 'Aktif' : 'Nonaktif'}</b><small>{p.actor} · {new Date(p.created_at).toLocaleString('id-ID')}</small><p>{p.reason}</p></li>)}</ul> : <p>Belum ada materi resmi yang dikonfigurasi.</p>}</section>
    </main></div>;
}
function Editor({ current, stage, busy, save }: { current?: DailyProgram; stage: string; busy: boolean; save(input: Record<string, unknown>): Promise<void> }) {
  const [steps, setSteps] = useState<DailyStep[]>(current?.steps ?? []);
  const [enabled, setEnabled] = useState(current?.enabled ?? false);
  const minute = current?.minuteUtc ?? 0;
  const [time, setTime] = useState(`${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`);
  function update(index: number, patch: Partial<DailyStep>) { setSteps(old => old.map((s, i) => i === index ? { ...s, ...patch } : s)); }
  function move(index: number, direction: number) {
    setSteps(old => { const next = [...old]; [next[index], next[index + direction]] = [next[index + direction], next[index]];
      return next.map((s, i) => ({ ...s, gapDays: i === 0 ? s.gapDays : Math.max(1, s.gapDays) })); });
  }
  return <form className={css.form} onSubmit={async event => { event.preventDefault(); const f = new FormData(event.currentTarget), [hour, min] = time.split(':').map(Number);
    await save({ action: 'program', stage, expectedVersion: current?.version ?? null, enabled, minuteUtc: hour * 60 + min, steps, reason: f.get('reason') }); }}>
    <label className={css.check}><input type='checkbox' checked={enabled} disabled={busy} onChange={e => setEnabled(e.target.checked)}/>Aktifkan materi tahap ini</label>
    <label>Waktu pengingat (UTC)<input type='time' required value={time} disabled={busy} onChange={e => setTime(e.target.value)}/></label>
    {stage === 'REGISTERED' && <p>Materi Duplication tersedia untuk member memulai bisnis. Tidak membuat pengingat kepada prospek yang sudah terdaftar.</p>}
    <small>UTC: WIB = UTC +7. Maksimal satu aktivitas per prospek per hari UTC. Materi baru berlaku untuk perjalanan baru; histori tetap utuh.</small>
    {steps.map((s, i) => <fieldset key={i} className={css.workflowStep}><legend>Materi {i + 1}</legend>
      <label>Jenis materi<select aria-label={`Jenis materi ${i + 1}`} value={s.supportKind ?? 'GENERAL'} disabled={busy} onChange={e => update(i, { supportKind: e.target.value as typeof supportKinds[number] })}>{supportKinds.map(k => <option key={k} value={k}>{k === 'GENERAL' ? 'Materi tahap' : k === 'TRAINING' ? 'Training' : 'Event'}</option>)}</select></label>
      <label>Judul materi<input aria-label={`Judul materi ${i + 1}`} required maxLength={200} disabled={busy} value={s.title} onChange={e => update(i, { title: e.target.value })}/></label>
      <label>Isi pesan<textarea aria-label={`Isi materi ${i + 1}`} maxLength={4000} disabled={busy} value={s.body} onChange={e => update(i, { body: e.target.value })}/></label>
      <small>Gunakan {'{nama_prospek}'}, {'{nama_sponsor}'} dan {'{referral}'}. Tanpa nama profil, kode member digunakan.</small>
      <label>{i === 0 ? 'Hari sejak masuk tahap' : 'Jeda hari dari materi sebelumnya'}<input aria-label={`Jeda hari materi ${i + 1}`} type='number' min={i === 0 ? 0 : 1} max={365} required value={s.gapDays} disabled={busy} onChange={e => update(i, { gapDays: Number(e.target.value) })}/></label>
      {(['imageUrl', 'videoUrl', 'linkUrl'] as const).map(key => <label key={key}>{key === 'imageUrl' ? 'URL gambar' : key === 'videoUrl' ? 'URL video' : 'Link materi'}<input aria-label={`${key} materi ${i + 1}`} type='url' pattern='https://.*' maxLength={2000} value={s[key] ?? ''} disabled={busy} onChange={e => update(i, { [key]: e.target.value || null })}/></label>)}
      <div className={css.actions}><button type='button' className={base.quiet} disabled={busy || i === 0} onClick={() => move(i, -1)}>Naikkan materi {i + 1}</button><button type='button' className={base.quiet} disabled={busy || i === steps.length - 1} onClick={() => move(i, 1)}>Turunkan materi {i + 1}</button><button type='button' className={base.quiet} disabled={busy} onClick={() => setSteps(old => old.filter((_, j) => j !== i))}>Hapus materi {i + 1}</button></div>
    </fieldset>)}
    <button type='button' className={base.secondary} disabled={busy || steps.length >= 20} onClick={() => setSteps(old => [...old, { title: '', body: '', gapDays: old.length ? 1 : 0, imageUrl: null, videoUrl: null, linkUrl: null }])}>Tambah materi harian</button>
    <label>Alasan perubahan materi<textarea name='reason' required maxLength={1000}/></label>
    <button className={base.primary} disabled={busy || enabled && !steps.length}>Simpan materi & jadwal</button>
  </form>;
}
