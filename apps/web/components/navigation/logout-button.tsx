"use client";
import {useRef, useState} from 'react';
import {useRouter} from 'next/navigation';
import styles from './logout-button.module.css';

export default function LogoutButton({label='Keluar akun'}:{label?:string}={}) {
  const router=useRouter();
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function logout() {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/v1/auth/logout', {
        method: 'POST', credentials: 'same-origin',
        headers: {'Content-Type': 'application/json'}, body: '{}',
      });
      if (!response.ok) throw new Error('Logout failed');
      router.replace('/login');router.refresh();
    } catch {
      pending.current = false;
      setBusy(false);
      setError('Belum berhasil keluar. Coba lagi.');
    }
  }
  return <div className={styles.container}>
    <button type="button" className={styles.button} disabled={busy} aria-busy={busy} onClick={logout}>
      <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none">
        <path d="M9 5H5v14h4M14 8l4 4-4 4M9 12h9"/>
      </svg>
      <span>{busy ? 'Sedang keluar…' : label}</span>
    </button>
    {error && <p className={styles.error} role="alert">{error}</p>}
  </div>;
}
