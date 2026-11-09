'use client';
import SectionMenu from '../../../components/navigation/section-menu';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import HepiLogo from '../../../components/brand/hepi-logo';
import { stages, stageLabels, templateKinds, renderTemplate, journeyLabels, memberJourneys, type MemberJourney, type LeadStage, type TemplateKind } from '../../../lib/crm/contracts';
import type { CrmView, CrmDetail } from '../../../lib/crm/service';
import base from '../dashboard.module.css';
import css from './crm.module.css';
import AutomationPanel from './automation-panel';
import { manualMessageText } from '../../../lib/crm/channels';

const at = (value: string) => new Date(value).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
const activityLabels: Record<string, string> = { CREATED: 'Prospek ditambahkan', STAGE_CHANGED: 'Tahap diperbarui', NOTE: 'Catatan interaksi', FOLLOWUP_SCHEDULED: 'Follow-up dijadwalkan', FOLLOWUP_DONE: 'Follow-up selesai', FOLLOWUP_CANCELLED: 'Follow-up dibatalkan', REQUESTED_CONTACT: 'Permintaan kontak terverifikasi', REGISTERED: 'Registrasi sah berhasil' };
export default function MemberCrm({ initial }: { initial: CrmView }) {
  const [data, setData] = useState(initial), [detail, setDetail] = useState<CrmDetail | null>(null);
  const [stage, setStage] = useState<LeadStage | ''>(''), [busy, setBusy] = useState(false), [message, setMessage] = useState(''), [locked, setLocked] = useState(false);
  const attempt = useRef<{ payload: string; key: string } | null>(null);
  const [journey, setJourney] = useState<MemberJourney>('today');
  const [kind, setKind] = useState<TemplateKind>('SHARING');
  const currentTemplate = data.templates.find(t => t.kind === kind);
  const total = Object.values(data.counts).reduce((sum, count) => sum + BigInt(count), BigInt(0)).toString();
  async function get<T>(url: string): Promise<T> {
    const response = await fetch(url, { cache: 'no-store' });
    if (response.status === 401 || response.status === 403) setLocked(true);
    if (!response.ok) throw new Error('Data belum dapat dimuat. Periksa sesi lalu coba lagi.');
    return response.json();
  }
  async function refresh(filter: string, after?: string) {
    const query = new URLSearchParams(); if (filter) query.set('stage', filter); if (after) query.set('afterId', after);
    const fresh = await get<CrmView>('/v1/crm?' + query);
    setData(old => after ? { ...fresh, leads: [...old.leads, ...fresh.leads] } : fresh);
  }
  async function select(leadId: string) {
    setBusy(true); setMessage('');
    try { setDetail(await get<CrmDetail>(`/v1/crm?leadId=${leadId}`)); requestAnimationFrame(() => document.getElementById('detail-prospek')?.scrollIntoView({ block: 'start', behavior: 'smooth' })); }
    catch (error) { setMessage((error as Error).message); } finally { setBusy(false); }
  }
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void refresh(stage).catch(() => setMessage('Pengingat belum dapat diperbarui. Muat ulang untuk mencoba lagi.'));
    }, 60000);
    return () => clearInterval(timer);
    // Refresh only reads internal reminders; it does not send messages.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage]);
  async function save(input: Record<string, unknown>): Promise<boolean> {
    setBusy(true); setMessage('');
    const payload = JSON.stringify(input), key = attempt.current?.payload === payload ? attempt.current.key : crypto.randomUUID();
    attempt.current = { payload, key };
    try {
      const response = await fetch('/v1/crm', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...input, idempotencyKey: key }) });
      if (response.status === 401 || response.status === 403) setLocked(true);
      if (!response.ok) throw new Error(response.status === 409 ? 'Data sudah berubah atau Email prospek sudah tercatat. Muat ulang sebelum mencoba lagi.' : 'Perubahan ditolak. Periksa isian dan sesi Anda.');
      const result: { id: string } = await response.json(); attempt.current = null;
      setMessage('Tersimpan.');
      try {
        await refresh(stage);
        const selected = input.action === 'create' ? result.id : detail?.lead.id;
        if (selected) setDetail(await get<CrmDetail>(`/v1/crm?leadId=${selected}`));
      } catch { setMessage('Tersimpan. Muat ulang untuk melihat data terbaru.'); }
      return true;
    } catch (error) { setMessage((error as Error).message); return false; } finally { setBusy(false); }
  }
  async function chooseJourney(next: MemberJourney) {
    setJourney(next);
    const filter = next === 'closing' ? 'INTERESTED' : '';
    setStage(filter);
    try { await refresh(filter); } catch { setMessage('Data belum dapat dimuat. Coba lagi.'); }
  }
  async function copy(value: string) {
    try { await navigator.clipboard.writeText(value); setMessage('Disalin. Tinjau isi dan izin penerima sebelum mengirim.'); }
    catch { setMessage('Salin teks yang ditampilkan.'); }
  }
  if (locked) return <main className={base.locked}><HepiLogo/><h1>CRM Member</h1><p>Sesi tidak lagi memiliki akses. Masuk kembali untuk melanjutkan.</p><Link href='/dashboard'>Member Area</Link></main>;
  return <div className={base.shell}>
    <aside className={base.sidebar}><Link href='/dashboard' aria-label='Beranda HepiPro'><HepiLogo/></Link><p className={base.navLabel}>MEMBER AREA</p><SectionMenu><nav aria-label='Navigasi member'><Link href='/dashboard'>Dashboard</Link><Link href='/dashboard/crm' aria-current='page'>CRM Saya</Link><Link href='/dashboard/daftarkan-member'>Daftarkan Member Baru</Link></nav></SectionMenu><small>Prospek Anda tetap privat.</small></aside>
    <main className={`${base.main} ${css.workspace}`}><header className={base.top}><div><p className={base.eyebrow}>HUBUNGAN YANG TERAWAT</p><h1>CRM Saya</h1></div><span className={base.account}>{data.memberCode}</span></header>
      <section className={css.welcome}><div><p className={base.eyebrow}>SMART CRM HEPIPRO</p><h2>Langkah kecil, hubungan yang tumbuh.</h2><p>Pilih aktivitas Anda. Materi dan jadwal sudah disiapkan untuk membantu.</p></div><Image src='/brand/v2/mascot/hepi-menyambut.png' alt='' width={108} height={98} priority/></section>
      <nav className={css.journeys} aria-label='Aktivitas CRM'>{memberJourneys.map((item, i) => <button key={item.id} type='button' disabled={busy} aria-pressed={journey === item.id} onClick={() => void chooseJourney(item.id)}><span aria-hidden='true'><Image src={`/brand/v2/icons/${['cari', 'aktivitas', 'jaringan'][i]}.svg`} alt='' width={22} height={22}/></span>{item.title}</button>)}</nav>
      <div className={css.quickStats}><span><b>{data.due}</b> perlu disapa</span><span><b>{total}</b> prospek</span><span><b>{data.counts.REGISTERED}</b> registrasi sah</span></div>
      <p role='status' aria-live='polite' className={base.message}>{message}</p>
      <details className={css.funnel}><summary>Perjalanan prospek · 6 tahap</summary>      <section aria-label='Pipeline prospek' className={css.pipeline}>{stages.map(s => <button key={s} type='button' disabled={busy} aria-pressed={stage === s} onClick={async () => { const next = stage === s ? '' : s; setStage(next); try { await refresh(next); } catch (error) { setMessage((error as Error).message); } }}><span>{stageLabels[s]}</span><b>{data.counts[s]}</b></button>)}</section>
<p>Closing diselesaikan melalui registrasi PIN yang sah. Duplication berarti akses member baru ke pola bisnis yang sama, bukan bukti aktivitas sudah dilakukan.</p></details>
      {journey === 'today' && <section className={base.card} aria-labelledby='reminder-title'><div className={css.sectionTitle}><h2 id='reminder-title'>Aktivitas hari ini</h2><button className={base.quiet} disabled={busy} onClick={() => void refresh(stage).catch(() => setMessage('Belum dapat diperbarui.'))}>Perbarui</button></div><p className={base.muted}>Maksimal 1 pengingat per prospek per hari UTC. Pilih aktivitas, tinjau pesan, lalu kirim manual hanya jika penerima mengizinkan.</p>{data.reminders.length ? <ul className={css.reminders}>{data.reminders.map(f => <li key={f.id}><div><b>{f.name} · {f.title}</b><span>{journeyLabels[f.stage]}</span><time>{at(f.due_at)}</time>{f.due && <span className={css.due}>Perlu ditindaklanjuti</span>}</div><button className={base.secondary} disabled={busy} onClick={() => void select(f.lead_id)}>Buka prospek</button></li>)}</ul> : <p className={base.muted}>Tidak ada aktivitas yang perlu dilakukan hari ini.</p>}</section>}
      {journey === 'closing' && <section className={base.card}><h2>Closing & Mulai Bisnis</h2><p>Pilih prospek yang siap mendaftar. PIN harus sah dan diotorisasi pemiliknya; calon member tetap mengonfirmasi sendiri.</p><p>Registrasi produksi tetap ditutup. Tidak ada komisi atau aktivasi dari perubahan tahap CRM.</p><h3>Mulai bisnis dengan langkah yang sama</h3><p>Member baru mendapat akses ke materi dan urutan bisnis Superadmin yang sama melalui CRM miliknya sendiri. Data prospek tidak ikut disalin.</p><button className={base.secondary} onClick={() => void chooseJourney('invite')}>Mulai cari prospek</button></section>}
      <div className={css.columns}><div className={base.stack}>{journey === 'invite' && <section className={base.card} id='tambah-prospek'><h2>Tambah prospek</h2><p className={base.muted}>Gunakan kontak yang diperoleh secara sah. Jangan masukkan NIK, data rekening, atau data sensitif.</p><form className={css.form} onSubmit={async event => { event.preventDefault(); const form = event.currentTarget, f = new FormData(form); if (await save({ action: 'create', name: f.get('name'), email: f.get('email') })) form.reset(); }}><label>Nama prospek<input name='name' required maxLength={200} autoComplete='off'/></label><label>Email prospek<input name='email' type='email' required maxLength={254} autoComplete='off'/></label><button className={base.primary} disabled={busy}>Simpan prospek</button></form></section>}
        <section className={base.card}><h2>{stage ? stageLabels[stage] : 'Semua prospek'}</h2><ul className={css.leadList}>{data.leads.map(l => <li key={l.id}><button type='button' disabled={busy} aria-current={detail?.lead.id === l.id} onClick={() => void select(l.id)}><b>{l.name}</b><small>{l.email}</small><span>{l.stopped ? l.stopped === 'OPT_OUT' ? 'Opt-out · dihentikan' : 'Menolak · dihentikan' : stageLabels[l.stage]} · {l.source === 'REFERRAL' ? 'Referral' : 'Manual'}</span></button></li>)}</ul>{!data.leads.length && <p className={base.muted}>Belum ada prospek pada tahap ini.</p>}{data.nextAfterId && <button className={base.quiet} disabled={busy} onClick={() => void refresh(stage, data.nextAfterId!).catch(() => setMessage('Prospek berikutnya belum dapat dimuat.'))}>Muat prospek berikutnya</button>}</section></div>
        <section className={`${base.card} ${css.details}`} id='detail-prospek'>{detail ? <>
          <h2>{detail.lead.name}</h2><p>{detail.lead.email}</p><p className={base.muted}>Perjalanan: {detail.lead.source === 'REFERRAL' ? 'Referral terverifikasi' : 'Input manual'} → {stageLabels[detail.lead.stage]}{detail.lead.member_code ? ` → ${detail.lead.member_code}` : ''}</p>{detail.lead.stage !== 'REGISTERED' && !detail.lead.stopped && <Link className={base.secondary} href='/dashboard/daftarkan-member'>Daftarkan prospek</Link>}<p className={base.muted}>{detail.lead.requested_contact ? 'Permintaan dihubungi melalui referral sudah diverifikasi.' : 'Kontak dicatat member. Ini bukan bukti izin pemasaran.'}</p>
          {detail.lead.stopped ? <p className={base.badge}>{detail.lead.stopped === 'OPT_OUT' ? 'Opt-out' : 'Menolak'} · follow-up dihentikan</p> : detail.lead.stage === 'REGISTERED' ? <p className={base.badge}>Terdaftar · {detail.lead.member_code}</p> : <details className={css.disclosure}><summary>Ubah tahap prospek</summary><form key={`stage-${detail.lead.id}-${detail.lead.version}`} className={css.form} onSubmit={async event => { event.preventDefault(); const f = new FormData(event.currentTarget); await save({ action: 'stage', leadId: detail.lead.id, expectedVersion: detail.lead.version, stage: f.get('stage') }); }}><label>Tahap prospek<select name='stage' aria-label='Tahap prospek' defaultValue={detail.lead.stage}>{stages.filter(s => s !== 'REGISTERED').map(s => <option key={s} value={s}>{stageLabels[s]}</option>)}</select></label><button className={base.secondary} disabled={busy}>Simpan tahap</button><small className={base.muted}>Terdaftar diperbarui otomatis setelah registrasi yang sah.</small></form></details>}
          <details className={css.disclosure}><summary>Catatan & jadwal tambahan</summary><form className={css.form} key={`note-${detail.lead.id}`} onSubmit={async event => { event.preventDefault(); const form = event.currentTarget, f = new FormData(form); if (await save({ action: 'note', leadId: detail.lead.id, note: f.get('note') })) form.reset(); }}><label>Catatan interaksi<textarea name='note' aria-label='Catatan interaksi' maxLength={2000} required/></label><button className={base.secondary} disabled={busy}>Tambah catatan</button></form>
          {detail.lead.stage !== 'REGISTERED' && !detail.lead.stopped && <form className={css.form} key={`schedule-${detail.lead.id}`} onSubmit={async event => { event.preventDefault(); const form = event.currentTarget, f = new FormData(form), when = new Date(String(f.get('dueAt'))); if (!Number.isFinite(when.getTime())) { setMessage('Tanggal follow-up belum valid.'); return; } if (await save({ action: 'schedule', leadId: detail.lead.id, title: f.get('title'), dueAt: when.toISOString() })) form.reset(); }}><h3>Jadwalkan follow-up</h3><label>Rencana tindak lanjut<input name='title' required maxLength={200}/></label><label>Waktu follow-up<input name='dueAt' type='datetime-local' required/></label><small className={base.muted}>Waktu mengikuti zona waktu perangkat Anda.</small><button className={base.secondary} disabled={busy}>Simpan jadwal</button></form>}
          </details>{detail.lead.stage !== 'REGISTERED' && !detail.lead.stopped && <form className={css.form} key={`response-${detail.lead.id}-${detail.lead.version}`} onSubmit={async event => { event.preventDefault(); const f = new FormData(event.currentTarget); await save({ action: 'response', leadId: detail.lead.id, expectedVersion: detail.lead.version, response: f.get('response') }); }}><h3>Respons prospek</h3><label>Respons terakhir<select aria-label='Respons terakhir' name='response' required><option value=''>Pilih respons yang benar-benar diterima</option><option value='CONTACTED'>Sudah diundang</option><option value='PRESENTING'>Sudah mengikuti presentasi</option><option value='FOLLOW_UP'>Minta didampingi</option><option value='INTERESTED'>Siap mendaftar</option><option value='REJECTED'>Menolak</option><option value='OPT_OUT'>Tidak ingin dihubungi lagi</option></select></label><small className={base.muted}>Catatan Anda, bukan bukti delivery. Penolakan/opt-out menghentikan seluruh pengingat dan tidak dapat dibuka kembali dari form ini.</small><button className={base.secondary} disabled={busy}>Catat respons</button></form>}
          <h3>Jadwal & hasil</h3><ul className={css.timeline}>{detail.followups.map(f => <li key={f.id}><b>{f.title}</b><small>{at(f.due_at)}{f.automation_kind ? ` · Automasi langkah ${f.position}` : ''} · {f.status === 'PENDING' ? 'Terjadwal' : f.status === 'DONE' ? 'Selesai' : 'Dibatalkan'}</small>{f.template_body !== null && <><div className={css.templatePreview}>{renderTemplate(f.template_body, data.memberCode, detail.lead.name, data.sponsorName)}</div><button className={base.quiet} onClick={() => void copy(manualMessageText({ text: renderTemplate(f.template_body!, data.memberCode, detail.lead.name, data.sponsorName), imageUrl: f.image_url, videoUrl: f.video_url, linkUrl: f.link_url }))}>Salin materi langkah {f.position}</button></>}{(f.image_url || f.video_url || f.link_url) && <div className={css.actions}>{f.image_url && <a href={f.image_url} target='_blank' rel='noopener noreferrer' className={base.quiet}>Lihat gambar</a>}{f.video_url && <a href={f.video_url} target='_blank' rel='noopener noreferrer' className={base.quiet}>Lihat video</a>}{f.link_url && <a href={f.link_url} target='_blank' rel='noopener noreferrer' className={base.quiet}>Buka link materi</a>}</div>}{f.status === 'PENDING' && <div className={css.actions}><button className={base.secondary} disabled={busy || !f.can_complete} onClick={() => void save({ action: 'followup', leadId: detail.lead.id, followupId: f.id, status: 'DONE' })}>Selesai follow-up</button><button className={base.quiet} disabled={busy} onClick={() => void save({ action: 'followup', leadId: detail.lead.id, followupId: f.id, status: 'CANCELLED' })}>{f.automation_kind ? 'Hentikan urutan' : 'Batalkan jadwal'}</button></div>}</li>)}</ul>
          <details className={css.disclosure}><summary>Histori aktivitas</summary><ul className={css.timeline}>{detail.activities.map(a => <li key={a.id}><b>{activityLabels[a.kind] ?? a.kind}</b><small>{at(a.occurred_at)}{a.to_stage ? ` · ${stageLabels[a.to_stage]}` : ''}</small>{a.note && <p>{a.note}</p>}</li>)}</ul></details>
        </> : <><h2>Detail prospek</h2><p className={base.muted}>Pilih prospek untuk mencatat interaksi dan menjadwalkan follow-up.</p></>}</section>
      </div>
      {journey === 'invite' && <section className={base.card}><h2>Link referral Anda</h2><code className={base.referral}>{data.referral}</code><button className={base.secondary} onClick={() => void copy(data.referral)}>Salin link referral</button><p className={base.muted}>Calon member dapat meminta informasi melalui link ini. Wallet dan PIN Anda tetap privat.</p></section>}
      <details className={`${base.card} ${css.disclosure}`} id='template'><summary>Draf pesan pribadi</summary><p className={base.muted}>Siapkan draf untuk ditinjau sebelum dibagikan. Tidak ada pesan yang dikirim otomatis. Gunakan {'{referral}'} untuk menyisipkan link Anda.</p><form key={`${kind}-${currentTemplate?.id ?? 'new'}`} className={css.form} onSubmit={async event => { event.preventDefault(); const f = new FormData(event.currentTarget); await save({ action: 'template', kind, title: f.get('title'), body: f.get('body') }); }}><label>Jenis template<select aria-label='Jenis template' value={kind} onChange={e => setKind(e.target.value as TemplateKind)}>{templateKinds.map(k => <option key={k} value={k}>{k === 'SHARING' ? 'Sharing' : k === 'EDUCATION' ? 'Edukasi' : 'Nurturing'}</option>)}</select></label><label>Judul template<input name='title' required maxLength={200} defaultValue={currentTemplate?.title ?? ''}/></label><label>Isi template<textarea name='body' aria-label='Isi template' required maxLength={4000} defaultValue={currentTemplate?.body ?? ''}/></label><button className={base.secondary} disabled={busy}>Simpan template</button></form>{currentTemplate && <><p className={base.muted}>Versi {currentTemplate.version} · draf pribadi, bukan materi resmi yang disahkan</p><div className={css.templatePreview}>{renderTemplate(currentTemplate.body, data.memberCode, detail?.lead.name ?? '', data.sponsorName)}</div><button className={base.quiet} onClick={() => void copy(renderTemplate(currentTemplate.body, data.memberCode, detail?.lead.name ?? '', data.sponsorName))}>Salin draf pesan</button></>}</details>
      <section className={base.card}><h2>Training & Event</h2><p>Materi pendukung dari Superadmin, tersedia di setiap aktivitas. Pilih materi yang sesuai; tidak ada pesan yang dikirim otomatis.</p>
        {data.materials.filter(m => m.support_kind !== 'GENERAL' || m.stage === 'REGISTERED').length ? data.materials.filter(m => m.support_kind !== 'GENERAL' || m.stage === 'REGISTERED').map(m => <details key={m.id} className={css.disclosure}><summary>{m.support_kind === 'EVENT' ? 'Event' : m.support_kind === 'TRAINING' ? 'Training' : 'Mulai bisnis'} · {m.title}</summary><small>{stageLabels[m.stage]}</small><p className={css.templatePreview}>{renderTemplate(m.body, data.memberCode, detail?.lead.name ?? '', data.sponsorName)}</p><div className={css.actions}>{m.image_url && <a className={base.quiet} href={m.image_url} target='_blank' rel='noopener noreferrer'>Lihat gambar</a>}{m.video_url && <a className={base.quiet} href={m.video_url} target='_blank' rel='noopener noreferrer'>Lihat video</a>}{m.link_url && <a className={base.quiet} href={m.link_url} target='_blank' rel='noopener noreferrer'>Buka materi</a>}<button className={base.secondary} disabled={!detail && m.body.includes('{nama_prospek}')} onClick={() => void copy(manualMessageText({ text: renderTemplate(m.body, data.memberCode, detail?.lead.name ?? '', data.sponsorName), imageUrl: m.image_url, videoUrl: m.video_url, linkUrl: m.link_url }))}>Salin materi</button></div></details>) : <p>Belum ada materi Training/Event yang diaktifkan Superadmin.</p>}
      </section>
      <details className={`${css.disclosure} ${base.card}`}><summary>Ringkasan & pengingat Email</summary><AutomationPanel key={String(data.reminderPreference.enabled)} data={data} busy={busy} save={save}/></details>
    </main>
  </div>;
}
