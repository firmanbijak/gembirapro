'use client';
import GoogleControls from '../../components/auth/google-controls';

import Link from 'next/link';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import styles from './login.module.css';

function readReferral(){try{return sessionStorage.getItem('hepipro.referral')||'';}catch{return '';}}
function subscribeReferral(changed:()=>void){window.addEventListener('storage',changed);return ()=>window.removeEventListener('storage',changed);}

type Phase = 'LOGIN' | 'MFA';
type Payload = Record<string, unknown>;
class FormError extends Error {}

// Use only the existing same-origin auth contract; cookies remain server-managed.
async function request(path: string, body?: Payload, signal?: AbortSignal): Promise<Payload> {
  const response = await fetch(`/v1/auth/${path}`, {
    method: body ? 'POST' : 'GET', credentials: 'same-origin', cache: 'no-store', signal,
    ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
  });
  if (!response.ok) {
    const message = response.status === 429 ? 'Terlalu banyak percobaan. Tunggu sebentar sebelum mencoba lagi.'
      : response.status === 401 && path === 'access/login' ? 'Email atau kode tidak sesuai. Gunakan kode terbaru yang masih berlaku.'
      : response.status === 401 && path === 'login' ? 'Email atau kata sandi belum sesuai. Silakan periksa kembali.'
      : response.status === 401 ? 'Sesi telah berakhir. Silakan masuk kembali.'
      : response.status === 422 ? 'Kode belum sesuai atau sudah kedaluwarsa. Periksa kode terbaru Anda.'
      : response.status === 403 ? 'Verifikasi belum dapat dilanjutkan. Silakan masuk kembali.'
      : 'Layanan belum dapat dihubungi. Silakan coba kembali.';
    throw new FormError(message);
  }
  const value: unknown = await response.json();
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new FormError('Respons belum dapat dipastikan. Silakan coba kembali.');
  return value as Payload;
}

function openDashboard(session: Payload) {
  if (typeof session.memberId !== 'string' || typeof session.role !== 'string') throw new FormError('Sesi belum dapat diverifikasi. Silakan masuk kembali.');
  window.location.assign(session.role === 'Superadmin' ? '/superadmin' : '/dashboard');
}

export default function LoginForm({switchAccount=false,initialMethod='PASSWORD',referral=''}:{switchAccount?:boolean;initialMethod?:'CODE'|'PASSWORD';referral?:string}) {
  const storedReferral=useSyncExternalStore(subscribeReferral,readReferral,()=> '');
  const activeReferral=referral||storedReferral;
  const registerHref='/register'+(activeReferral?'?ref='+encodeURIComponent(/^HP[0-9]{3,19}$/i.test(activeReferral)?activeReferral.toUpperCase():'INVALID'):'');
  useEffect(()=>{if(/^HP[0-9]{3,19}$/i.test(referral))try{sessionStorage.setItem('hepipro.referral',referral.toUpperCase());}catch{/* Explicit referral remains available. */}},[referral]);
  const [phase, setPhase] = useState<Phase>('LOGIN');
  const [method,setMethod]=useState<'CODE'|'PASSWORD'>(initialMethod);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [code, setCode] = useState('');
  const [rememberDevice, setRememberDevice] = useState(false);
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(!switchAccount);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const running = useRef(false);
  const errorRef = useRef<HTMLParagraphElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if(switchAccount)return;
    const controller = new AbortController();
    request('session', undefined, controller.signal).then(openDashboard).catch(() => {
      // An absent/Pending session never grants access or skips MFA.
    }).finally(() => { if (!controller.signal.aborted) setChecking(false); });
    return () => controller.abort();
  }, [switchAccount]);
  useEffect(() => { if (error) errorRef.current?.focus(); }, [error]);
  useEffect(() => { if (phase === 'MFA' && !busy && !error) codeRef.current?.focus(); }, [phase, busy, error]);

  async function run(action: () => Promise<void>) {
    if (running.current || checking) return;
    running.current = true; setBusy(true); setError(''); setNotice('');
    try { await action(); }
    catch (cause) { setError(cause instanceof FormError ? cause.message : 'Koneksi terputus. Silakan coba kembali.'); }
    finally { running.current = false; setBusy(false); }
  }
  async function sendCode() {
    const result = await request('mfa/send', {});
    if (typeof result.challengeId !== 'string' || !result.challengeId) throw new FormError('Kode belum dapat dikirim. Silakan coba kembali.');
    setChallengeId(result.challengeId); setCode('');
    setNotice('Kode verifikasi telah dikirim ke Email akun Anda.');
  }
  async function login() {
    const result = method==='CODE'?await request('access/login',{email,code:password}):await request('login', { email, password });
    setPassword(''); setShowPassword(false);
    if (result.state === 'MFA_REQUIRED') {
      setPhase('MFA'); setChallengeId(null); setRememberDevice(false);
      await sendCode();
    } else if (result.state === 'ACTIVE') openDashboard(await request('session'));
    else throw new FormError('Sesi belum dapat dipastikan. Silakan coba kembali.');
  }
  async function recover(){
    if(!emailRef.current?.reportValidity())return;
    await run(async()=>{
      await request('access/request',{email});
      setPassword(''); setShowPassword(false);
      setNotice('Jika Email terdaftar, kode baru akan dikirim. Periksa kotak masuk dan spam.');
    });
  }
  async function verify() {
    if (!challengeId) throw new FormError('Minta kode verifikasi terlebih dahulu.');
    const result = await request('mfa/verify', { challengeId, code, rememberDevice });
    setCode('');
    if (result.state !== 'ACTIVE') throw new FormError('Verifikasi belum selesai. Silakan coba kembali.');
    openDashboard(await request('session'));
  }
  async function restart() {
    await request('logout', {});
    setPhase('LOGIN'); setCode(''); setChallengeId(null); setRememberDevice(false);
    setTimeout(() => emailRef.current?.focus(), 0);
  }

  return <>
    <div className={styles.cardHeading}>
      <span className={styles.entryIcon} aria-hidden="true"><svg viewBox="0 0 24 24" fill="none"><path d="M14 5h4a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-4M4 12h11m-4-4 4 4-4 4" /></svg></span>
      <p className={styles.kicker}>{phase === 'LOGIN' ? 'AKUN HEPIPRO' : 'SATU LANGKAH LAGI'}</p>
      <h2 id="login-title">{phase === 'LOGIN' ? 'Masuk ke akun Anda' : 'Verifikasi keamanan'}</h2>
      <p className={styles.description}>{phase === 'LOGIN' ? method==='CODE'?'Masukkan Email dan kode login Anda.':'Masukkan Email dan kata sandi Anda.' : 'Masukkan kode dari Email akun Anda untuk melanjutkan.'}</p>
    </div>
    <form onSubmit={event => { event.preventDefault(); void run(phase === 'LOGIN' ? login : verify); }} aria-busy={busy || checking}>
      <fieldset disabled={busy || checking} className={styles.fields}>
        <legend className={styles.srOnly}>{phase === 'LOGIN' ? (method==='CODE'?'Email dan kode login':'Email dan kata sandi') : 'Kode keamanan MFA'}</legend>
        {phase === 'LOGIN' ? <>
          <label htmlFor="login-email">Email</label>
          <input ref={emailRef} id="login-email" name="email" type="email" autoComplete="username" autoCapitalize="none" spellCheck={false} required value={email} onChange={event => setEmail(event.target.value)} placeholder="nama@email.com" />
          <label htmlFor="login-password">{method==='CODE'?'Kode login 6 karakter':'Kata sandi'}</label>
          <div className={styles.passwordField}>
            <input id="login-password" name="password" type={showPassword ? 'text' : 'password'} autoComplete={method==='CODE'?'one-time-code':'current-password'} inputMode={method==='CODE'?'numeric':undefined} pattern={method==='CODE'?'[0-9]{6}':undefined} minLength={method==='CODE'?6:undefined} maxLength={method==='CODE'?6:1024} required value={password} onChange={event => setPassword(event.target.value)} placeholder={method==='CODE'?'6 angka dari Email':'Masukkan kata sandi'} />
            <button type="button" className={styles.reveal} aria-label={showPassword ? (method==='CODE'?'Sembunyikan kode login':'Sembunyikan kata sandi') : (method==='CODE'?'Tampilkan kode login':'Tampilkan kata sandi')} aria-pressed={showPassword} aria-controls="login-password" onClick={() => setShowPassword(!showPassword)}>
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" />{showPassword && <path d="m3 3 18 18" />}</svg>
            </button>
          </div>
        </> : <>
          <label htmlFor="login-code">Kode verifikasi</label>
          <input ref={codeRef} id="login-code" name="code" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6,10}" maxLength={10} required value={code} onChange={event => setCode(event.target.value)} placeholder="Masukkan kode dari Email" />
          <label className={styles.trust}><input type="checkbox" checked={rememberDevice} onChange={event => setRememberDevice(event.target.checked)} /><span>Percayai perangkat ini<small>Hanya untuk perangkat pribadi. Masa berlaku mengikuti kebijakan keamanan.</small></span></label>
        </>}
        <button className={styles.submit} type="submit" disabled={phase === 'MFA' && !challengeId}>
          {busy || checking ? <span className={styles.spinner} aria-hidden="true" /> : null}
          {checking ? 'Memeriksa sesi…' : busy ? 'Memproses…' : phase === 'LOGIN' ? 'Masuk' : 'Verifikasi & Masuk'}
          {!busy && !checking && <span aria-hidden="true">→</span>}
        </button>
      </fieldset>
      {phase==='LOGIN'&&<div className={styles.loginOptions}>
        {method==='PASSWORD'?<Link href='/forgot-password' className={styles.textButton}>Lupa Password?</Link>:<button type="button" disabled={busy||checking} className={styles.textButton} onClick={()=>void recover()}>Kirim Kode Login Email</button>}
        <button type="button" disabled={busy||checking} className={styles.textButton} onClick={()=>{setMethod(method==='CODE'?'PASSWORD':'CODE');setPassword('');setShowPassword(false);setError('');setNotice('');}}>{method==='CODE'?'Gunakan kata sandi':'Gunakan kode Email'}</button>
      </div>}
      <div className={styles.feedback}>
        <p role="alert" ref={errorRef} tabIndex={-1} className={styles.error} hidden={!error}>{error}</p>
        <p role="status" className={styles.notice}>{checking ? 'Memeriksa sesi Anda dengan aman.' : notice}</p>
      </div>
      {phase === 'MFA' && <div className={styles.mfaActions}>
        <button type="button" className={styles.textButton} disabled={busy || checking} onClick={() => void run(sendCode)}>{challengeId ? 'Kirim ulang kode' : 'Kirim kode verifikasi'}</button>
        <button type="button" className={styles.textButton} disabled={busy || checking} onClick={() => void run(restart)}>Gunakan akun lain</button>
      </div>}
    </form>
    {phase==='LOGIN'&&<GoogleControls mode="login"/>}
    {phase==='LOGIN'&&<p className={styles.signup}>Belum punya akun? <Link href={registerHref}>Daftar Sekarang</Link></p>}
    <p className={styles.security}><svg aria-hidden="true" viewBox="0 0 24 24" fill="none"><path d="M7 10V7a5 5 0 0 1 10 0v3M6 10h12v11H6z" /><path d="M12 14v3" /></svg> Masuk dengan aman ke akun Anda.</p>
    <noscript><p className={styles.error}>Aktifkan JavaScript untuk masuk dengan aman.</p></noscript>
  </>;
}
