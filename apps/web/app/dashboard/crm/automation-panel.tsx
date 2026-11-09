'use client';
import { useState } from 'react';
import type { CrmView } from '../../../lib/crm/service';
import base from '../dashboard.module.css';

export default function AutomationPanel({ data, busy, save }: { data: CrmView; busy: boolean; save(value: Record<string, unknown>): Promise<boolean> }) {
  const [remindersEnabled, setRemindersEnabled] = useState(data.reminderPreference.enabled);
  return <section className={base.card} id='automasi'>
    <p className={base.eyebrow}>PROSPECTING → INVITING → PRESENTING → FOLLOW-UP → CLOSING → DUPLICATION</p><h2>Ringkasan aktivitas</h2>
    <p className={base.muted}>Ikuti aktivitas hari ini. Materi dan jadwal dikelola Superadmin. Satu aktivitas per prospek per hari; pesan ke prospek tidak dikirim otomatis.</p>
    <div className={base.stats}><article><span>Urutan berjalan</span><strong>{data.automation.runs.active}</strong></article><article><span>Urutan selesai</span><strong>{data.automation.runs.completed}</strong></article><article><span>Aktivitas selesai</span><strong>{data.automation.completedTasks}</strong><small>{data.automation.notes} catatan interaksi</small></article></div>
    {!data.automation.managedStages.length && <p className={base.muted}>Superadmin belum menyiapkan materi harian. Catatan dan jadwal internal Anda tetap tersedia.</p>}
    <label style={{ display: 'flex', gap: 12, alignItems: 'start', padding: '16px 0', lineHeight: 1.6 }}><input type='checkbox' style={{ width: 20, height: 20, flexShrink: 0, marginTop: 4 }} disabled={busy} checked={remindersEnabled} onChange={e => {
      const enabled = e.target.checked; setRemindersEnabled(enabled);
      void save({ action: 'reminderPreference', enabled }).then(ok => { if (!ok) setRemindersEnabled(!enabled); });
    }}/>Kirim satu rangkuman aktivitas CRM per hari ke Email akun saya yang terverifikasi.</label>
    <small>{data.reminderPreference.configured ? `Jadwal mengikuti ${data.reminderPreference.timeZone} dan jam tenang yang diatur Superadmin.` : 'Pengiriman belum diaktifkan Superadmin. Pilihan Anda disimpan.'} Anda dapat menonaktifkan kapan saja. Bukan izin mengirim pesan ke prospek.</small>
  </section>;
}
