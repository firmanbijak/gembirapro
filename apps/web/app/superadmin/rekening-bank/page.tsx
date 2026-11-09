import type { Metadata } from "next";
import { headers } from "next/headers";
import { getManualPaymentRuntime } from "../../../lib/payments/environment.ts";
import { ManualPaymentError } from "../../../lib/payments/private-data.ts";
import BankForm from "./bank-form";
import styles from "./bank.module.css";

export const metadata: Metadata = { title: "Rekening Bank | HepiPro", robots: { index: false, follow: false } };

async function checkAccess(cookie: string | null) {
  try {
    const banks = await getManualPaymentRuntime().service.listManagedBanks(cookie);
    return { banks, message: "" };
  } catch (error) {
    const message = error instanceof ManualPaymentError && error.code === "MFA_REQUIRED"
      ? "Verifikasi MFA ulang diperlukan sebelum mengelola rekening."
      : "Login Superadmin dan verifikasi MFA diperlukan. Jika sudah login, periksa ketersediaan layanan.";
    return { banks: null, message };
  }
}

export default async function BankPage() {
  const cookie = (await headers()).get("cookie");
  const { banks, message } = await checkAccess(cookie);
  return <main className={styles.page}>
    <section className={styles.card} aria-labelledby="bank-title">
      <p className={styles.eyebrow}>HepiPro · Superadmin</p>
      <h1 id="bank-title">Rekening bank perusahaan</h1>
      {banks ? <>
        <p>Isi rekening resmi untuk pembayaran PIN. Pastikan seluruh data benar sebelum mengaktifkannya.</p>
        <BankForm initialBanks={banks} />
      </> : <p role="status">{message}</p>}
    </section>
  </main>;
}
