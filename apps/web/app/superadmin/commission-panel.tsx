'use client';
import { useState } from 'react';
import type { PackageCommissionView, readCommissionHistory } from '../../lib/commissions/management';
import type { CommissionPlansView } from '../../lib/commissions/plan-management';
import type { OperationsView } from '../../lib/superadmin/service';
import base from '../dashboard/dashboard.module.css';
import css from './operations.module.css';
const money = (value: string) => 'Rp' + new Intl.NumberFormat('id-ID').format(BigInt(value));
type History = Awaited<ReturnType<typeof readCommissionHistory>>;
export default function CommissionPanel({ configs, plans, specs, history, busy, save }: {
  configs: PackageCommissionView[]; plans: CommissionPlansView; specs: OperationsView['packageSpecs']; history: History; busy: boolean;
  save(input: Record<string, unknown>): Promise<boolean>;
}) {
  const [selected, setSelected] = useState('');
  const config = configs.find(c => c.packageId === selected);
  const spec = specs.find(s => s.package_id === selected);
  const release = plans.releases.find(r => r.package_id === selected);
  const rate = (form: FormData, name: string) => String(form.get(name) ?? '').trim();
  return <section id='commissions' className={base.card}><h2>Pengaturan Komisi</h2>
    <p className={base.muted}>Pilih paket, isi seluruh tarif Rupiah, lalu simpan. Rp0 berarti komisi tersebut tidak diberikan. Versi lama tetap tersimpan.</p>
    <label>Paket Produk<select aria-label='Paket Produk untuk komisi' value={selected} onChange={event => setSelected(event.target.value)}><option value=''>Pilih paket</option>{configs.map(c => <option key={c.packageId} value={c.packageId}>{c.code} · {c.name} · {c.kind === 'RO' ? 'RO' : 'Registrasi'}</option>)}</select></label>
    {config && <>
      <p role='status'>Status plan: {release?.enabled ? `Active · versi ${release.version} · aktif ${new Date(release.effective_at).toLocaleString('id-ID')}` : 'Belum Active'}</p>
      {spec ? <p>SKU: {spec.sku_ref} · Nilai paket: {money(spec.value_idr)} · {spec.product_type === 'PHYSICAL' ? 'Produk fisik' : 'Produk digital'}</p> : <p>Lengkapi SKU dan nilai paket di Paket Produk sebelum mengaktifkan komisi.</p>}
      <form className={css.form} key={`${config.packageId}-${config.version}-${release?.version??0}`} onSubmit={async event => {
        event.preventDefault(); const form = new FormData(event.currentTarget);
        const rates = { ...(config.kind === 'RO' ? { hsRo: rate(form,'hsRo') } : { hsFirst5: rate(form,'hsFirst5'), hs6plus: rate(form,'hs6plus') }),
          hg: Array.from({ length: 10 }, (_, i) => rate(form,`hg${i + 1}`)), hsu: rate(form,'hsu') };
        await save({ action: 'commissionPlanActivate', packageId: config.packageId, expectedConfigVersion: config.version,
          expectedReleaseVersion: release?.version ?? null, rates });
      }}>
        <h3>{config.name} · {config.kind === 'RO' ? 'Repeat Order' : 'Registrasi'}</h3>
        <details className={css.rateDetails} open><summary>Tarif HS dan HSU</summary><div className={css.rateFields}>
          {(config.kind === 'RO' ? [['hsRo', 'HS RO flat', config.rates.hsRo]] : [['hsFirst5', 'HS closing 1–5', config.rates.hsFirst5], ['hs6plus', 'HS closing 6+', config.rates.hs6plus]]).map(([name, title, value]) => <label key={name!}>{title} (Rupiah)<input name={name!} inputMode='numeric' pattern='(0|[1-9][0-9]*)' maxLength={19} defaultValue={value ?? ''} required /></label>)}
          <label>HSU (Rupiah)<input name='hsu' inputMode='numeric' pattern='(0|[1-9][0-9]*)' maxLength={19} defaultValue={config.rates.hsu ?? ''} required /></label>
        </div></details>
        <details className={css.rateDetails}><summary>Tarif HG · Generasi 1–10</summary><div className={css.rateFields}>{config.rates.hg.map((value, index) => <label key={index}>HG Gen {index + 1} (Rupiah)<input name={`hg${index + 1}`} inputMode='numeric' pattern='(0|[1-9][0-9]*)' maxLength={19} defaultValue={value ?? ''} required /></label>)}</div></details>
        {config.kind === 'REGISTRATION' && config.maximumIdr !== null && <p>Maksimum simulasi versi tarif saat ini: {money(config.maximumIdr)}. Bukan batas permanen.</p>}
        <button disabled={busy || !spec || spec.product_type !== 'PHYSICAL'} className={base.primary}>Simpan &amp; Aktifkan</button>
      </form>
      {spec?.product_type === 'DIGITAL' && <p>Aktivasi komisi produk digital masih terkunci sampai aturan kelayakan SKU diputuskan.</p>}
      <details className={css.rateDetails}><summary>Riwayat plan</summary><ul className={css.list}>{plans.audit.filter(a => a.package_id === config.packageId).map(a => <li key={`${a.event}-${a.id}`}>{a.event === 'PLAN_ACTIVATED' ? 'Plan diaktifkan' : a.event === 'PLAN_APPROVED' ? 'Plan lama disahkan' : 'Draft lama disimpan'} · v{a.version} · Superadmin #{a.actor} · {new Date(a.at).toLocaleString('id-ID')}</li>)}</ul></details>
    </>}
    <h3>20 alokasi terbaru</h3><p className={base.muted}>Histori permanen; belum menunjukkan pencairan. Total daftar: {money(history.recentTotalIdr)}.</p>
    {history.recent.length ? <div className={css.table}><table><thead><tr><th>Order</th><th>Komisi</th><th>Nominal</th></tr></thead><tbody>{history.recent.map(c => <tr key={c.id}><td>#{c.order_id}</td><td>{c.commission_kind}{c.generation ? ` Gen ${c.generation}` : ''}</td><td>{money(c.amount_idr)}</td></tr>)}</tbody></table></div> : <p>Belum ada alokasi komisi yang tercatat.</p>}
  </section>;
}
