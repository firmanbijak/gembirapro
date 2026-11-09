"use client";

import { useRef, useState, type FormEvent } from "react";
import type { ManagedBank } from "../../../lib/payments/manual-bank.ts";
import styles from "./bank.module.css";

export default function BankForm({ initialBanks }: { initialBanks: ManagedBank[] }) {
  const busy = useRef(false);
  const newCode = useRef<string | null>(null);
  const [banks, setBanks] = useState(initialBanks);
  const [selected, setSelected] = useState<ManagedBank | null>(null);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setMessage("");
    const form = event.currentTarget;
    const fields = new FormData(form);
    const code = selected?.code ?? (newCode.current ??= crypto.randomUUID());
    try {
      const response = await fetch("/v1/company-bank-accounts", {
        method: "POST", credentials: "same-origin", cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code, bankCode: fields.get("bankCode"), bankName: fields.get("bankName"),
          accountNumber: fields.get("accountNumber"), holderName: fields.get("holderName"),
          enabled: fields.get("enabled") === "on", reason: fields.get("reason"),
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        const errors: Record<string, string> = {
          MFA_REQUIRED: "Verifikasi MFA ulang diperlukan. Lakukan verifikasi lalu muat ulang halaman ini.",
          FORBIDDEN: "Akses ditolak. Gunakan sesi Superadmin yang sah.",
          INVALID_INPUT: "Periksa kembali isian rekening dan alasan perubahan.",
          CONFLICT: "Data rekening bertentangan dengan data tersimpan. Periksa kode rekening.",
          UNAVAILABLE: "Layanan belum tersedia. Data belum dikonfirmasi tersimpan.",
        };
        setMessage(response.status === 401 ? "Sesi berakhir. Silakan login kembali." :
          errors[result.error] ?? "Rekening belum dapat disimpan. Periksa sesi dan coba lagi.");
        return;
      }
      form.reset();
      newCode.current = null;
      setSelected(null);
      setMessage(result.enabled ? "Rekening tersimpan dan aktif untuk pembayaran." : "Rekening tersimpan dalam keadaan nonaktif.");
      try {
        const refreshed = await fetch("/v1/company-bank-accounts/manage", { credentials: "same-origin", cache: "no-store" });
        if (!refreshed.ok) throw new Error();
        setBanks(await refreshed.json());
      } catch {
        setMessage("Rekening tersimpan. Muat ulang halaman untuk memperbarui daftar; verifikasi MFA ulang jika diminta.");
      }
    } catch {
      setMessage("Hasil penyimpanan belum dapat dipastikan. Periksa koneksi sebelum mencoba kembali.");
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  return <>
    <section className={styles.list} aria-labelledby="accounts-title">
      <h2 id="accounts-title">Daftar rekening</h2>
      {banks.length === 0 ? <p>Belum ada rekening. Tambahkan rekening resmi untuk mulai menerima pembayaran PIN.</p> : <ul>
        {banks.map(bank => <li key={bank.id}>
          <div><strong>{bank.bankName}</strong><span>Rekening berakhir {bank.accountNumber.slice(-4)} · {bank.enabled ? "Aktif" : "Nonaktif"}</span></div>
          <button type="button" disabled={pending} onClick={() => { setSelected(bank); setMessage(""); }}>Edit rekening</button>
        </li>)}
      </ul>}
      {!banks.some(bank => bank.enabled) && <p>Belum ada rekening aktif. Tujuan transfer PIN belum tersedia.</p>}
      {selected && <button type="button" disabled={pending} onClick={() => { setSelected(null); setMessage(""); }}>Tambah rekening baru</button>}
    </section>
    <form key={selected?.id ?? "new"} className={styles.form} onSubmit={submit} autoComplete="off">
    <h2>{selected ? "Edit rekening" : "Tambah rekening"}</h2>
    <fieldset disabled={pending} className={styles.fields}>
      <small>Perubahan disimpan sebagai versi baru. Rekening pada order lama tetap sama.</small>
      <div className={styles.row}>
        <label>Nama Bank<input name="bankName" required maxLength={200} defaultValue={selected?.bankName ?? ""} /></label>
        <label>Kode Bank<input name="bankCode" required maxLength={100} defaultValue={selected?.bankCode ?? ""} /></label>
      </div>
      <label>Nomor Rekening<input name="accountNumber" required minLength={3} maxLength={64} spellCheck={false} defaultValue={selected?.accountNumber ?? ""} /></label>
      <label>Nama Pemilik Rekening<input name="holderName" required maxLength={200} defaultValue={selected?.holderName ?? ""} /></label>
      <label>Alasan penambahan atau perubahan<textarea name="reason" required maxLength={1000} rows={3} /></label>
      <label>Status<select name="enabled" defaultValue={selected?.enabled ? "on" : "off"}>
        <option value="off">Nonaktif</option><option value="on">Aktif</option>
      </select></label>
      <button type="submit">{pending ? "Menyimpan…" : "Simpan rekening"}</button>
    </fieldset>
    <p role="status" aria-live="polite" className={styles.status}>{message}</p>
  </form></>;
}
