'use client';
import { useState } from 'react';
import type { ReminderSettings } from '../../../lib/crm/reminder-policy';
import base from '../../dashboard/dashboard.module.css';
import css from '../../dashboard/crm/crm.module.css';
const time = (minute?: number) => minute === undefined ? '' : `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
export default function ReminderSettingsForm({ current, busy, save }: { current: ReminderSettings | null; busy: boolean; save(value: Record<string, unknown>): Promise<void> }) {
  const [enabled, setEnabled] = useState(current?.enabled ?? false);
  return <section className={base.card} id='smart-reminder'><h2>Smart Reminder Email member</h2>
    <p>Satu rangkuman harian ke alamat akun terverifikasi, hanya untuk member yang memilih mengaktifkannya. Tidak mengirim pesan kepada prospek. WhatsApp belum aktif.</p>
    <form className={css.form} onSubmit={async event => { event.preventDefault(); const f = new FormData(event.currentTarget);
      const minutes = (name: string) => { const [hour, minute] = String(f.get(name)).split(':').map(Number); return hour * 60 + minute; };
      await save({ action: 'reminderSettings', expectedVersion: current?.version ?? null, enabled, timeZone: f.get('timeZone'), sendMinute: minutes('sendTime'), quietStart: minutes('quietStart'), quietEnd: minutes('quietEnd'), subject: f.get('subject'), body: f.get('body'), reason: f.get('reason') }); }}>
      <label className={css.check}><input type='checkbox' checked={enabled} disabled={busy} onChange={e => setEnabled(e.target.checked)}/>Aktifkan rangkuman Email untuk member yang mengizinkan</label>
      <label>Zona waktu<input name='timeZone' required maxLength={100} placeholder='Contoh: Asia/Jakarta' defaultValue={current?.time_zone ?? ''}/></label>
      <label>Jam rangkuman<input name='sendTime' type='time' required defaultValue={time(current?.send_minute)}/></label>
      <label>Mulai jam tenang<input name='quietStart' type='time' required defaultValue={time(current?.quiet_start)}/></label>
      <label>Akhir jam tenang<input name='quietEnd' type='time' required defaultValue={time(current?.quiet_end)}/></label>
      <label>Subjek Email<input name='subject' required maxLength={200} defaultValue={current?.subject ?? 'Pengingat aktivitas CRM HepiPro'}/></label>
      <label>Template rangkuman<textarea name='body' required maxLength={4000} defaultValue={current?.body ?? 'Ringkasan aktivitas CRM Anda.\n\n{activities}\n\nBuka dashboard: {dashboard}'}/></label>
      <small>Variabel: {'{member}'}, {'{activities}'}, {'{dashboard}'}. Dua variabel terakhir wajib ada. Data yang tidak lengkap menghasilkan pesan singkat untuk membuka dashboard, tanpa detail prospek.</small>
      <label>Alasan perubahan pengingat<textarea name='reason' required maxLength={1000}/></label>
      <button className={base.primary} disabled={busy}>Simpan Smart Reminder</button>
    </form>
    {current && <p className={base.muted}>Versi {current.version} · {current.enabled ? 'Aktif' : 'Nonaktif'} · {current.time_zone} · perubahan diaudit. Pengiriman memerlukan worker internal yang dijalankan secara terkontrol.</p>}
  </section>;
}
