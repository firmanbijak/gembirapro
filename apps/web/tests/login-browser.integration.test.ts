import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdir, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import pg from 'pg';
import { createLoginService, provisionLoginCredential } from '../lib/auth/service.ts';
import { handleAuth, type AuthAction } from '../lib/auth/http.ts';
import { createVerificationService } from '../lib/verification/service.ts';
import { testPolicy } from './helpers/verification.ts';

const testUrl = process.env.HEPIPRO_TEST_DB_URL;
const frontend = process.env.HEPIPRO_BROWSER_APP_URL;
type BrowserRoute = { request(): { url(): string }; fetch(options: { url: string }): Promise<unknown>;
  fulfill(options: unknown): Promise<void>; abort(): Promise<void>; fallback(): Promise<void> };

test('Premium login browser with real PostgreSQL auth/MFA and disposable delivery fixtures', {
  skip: !testUrl || !frontend || !process.env.HEPIPRO_PLAYWRIGHT_MODULE, timeout: 180_000,
}, async t => {
  const admin = new pg.Client({ connectionString: testUrl }); await admin.connect();
  let schema: string | undefined, pool: pg.Pool | undefined;
  let closeBrowser: (() => Promise<void>) | undefined;
  let closeServer: (() => Promise<void>) | undefined;
  try {
    assert.equal((await admin.query('SELECT current_database() AS name')).rows[0].name, 'hepipro_p02a_test');
    schema = `login_ui_${process.pid}_${randomBytes(4).toString('hex')}`;
    await admin.query(`CREATE SCHEMA ${schema}`); await admin.query(`SET search_path TO ${schema}`);
    const migrations = process.env.HEPIPRO_MIGRATIONS_DIR ?? path.resolve(import.meta.dirname, '../../../db/migrations');
    for (const file of (await readdir(migrations)).filter(file => file.endsWith('.up.sql')).sort()) await admin.query(await readFile(path.join(migrations, file), 'utf8'));
    pool = new pg.Pool({ connectionString: testUrl, max: 2, options: `-c search_path=${schema}`, statement_timeout: 12_000 });
    const ids = (await pool.query("INSERT INTO members(status) VALUES('Aktif'),('Aktif') RETURNING id")).rows as { id: string }[];
    const password = randomBytes(24).toString('base64url');
    for (const [index, member] of ids.entries()) await provisionLoginCredential(pool, {
      memberId: member.id, email: `login-ui-${index}@example.test`, password, enabled: true,
      contactVerificationRef: 'isolated-browser-contact-verification',
    }, 12);
    await pool.query('INSERT INTO verification_superadmins(member_id,enabled) VALUES($1,true)', [ids[1].id]);
    const messages: { challengeId: string; code: string }[] = [];
    let unavailableDelivery = false;
    const otp = createVerificationService({ pool, purpose: 'login_mfa', policy: testPolicy,
      otpSecret: randomBytes(48).toString('hex'), fingerprintSecret: randomBytes(48).toString('hex'),
      email: { async send(input) { if (unavailableDelivery) throw new Error('Isolated provider unavailable'); messages.push(input); } },
      whatsapp: { async send() { throw new Error('No WA provider in test'); } }, adminAuth: { secret: '', issuer: 'login-ui-test' },
    });
    const auth = createLoginService({ pool, otp, secret: randomBytes(48).toString('hex'), rateSecret: randomBytes(48).toString('hex'), issuer: 'login-ui-disposable',
      policy: { sessionSeconds: 3600, pendingSeconds: 300, freshMfaSeconds: 300, windowSeconds: 900, accountLimit: 100, globalLimit: 200, passwordMinLength: 12 } });
    // Enable trust via the existing Superadmin service after real password + OTP.
    const bootstrap = await auth.login({ email: 'login-ui-1@example.test', password }, null);
    const pending = `${bootstrap.cookie.name}=${bootstrap.cookie.value}`;
    const sent = await auth.sendMfa(pending);
    const verified = await auth.verifyMfa(pending, { ...sent, code: messages.at(-1)!.code, rememberDevice: false });
    const verifiedCookie = `${verified.cookie.name}=${verified.cookie.value}`;
    await auth.updateTrustedPolicy(verifiedCookie, { enabled: true, validityDays: 30, reason: 'Isolated UI test policy' });
    await auth.logout(verifiedCookie);
    const origin = 'https://hepipro.test';
    const actions: Record<string, AuthAction> = { '/v1/auth/login': 'login', '/v1/auth/session': 'session', '/v1/auth/logout': 'logout', '/v1/auth/mfa/send': 'sendMfa', '/v1/auth/mfa/verify': 'verifyMfa' };
    const server = createServer(async (req, res) => {
      try {
        const chunks: Buffer[] = []; for await (const chunk of req) chunks.push(Buffer.from(chunk));
        const headers = new Headers(); for (const [key, value] of Object.entries(req.headers)) if (value) headers.set(key, Array.isArray(value) ? value.join(';') : value);
        const action = actions[req.url ?? ''];
        if (!action) { res.writeHead(404); res.end(); return; }
        const response = await handleAuth(new Request(origin + req.url, { method: req.method, headers, ...(req.method === 'POST' ? { body: Buffer.concat(chunks) } : {}) }), action, () => ({ service: auth, origin }));
        const responseHeaders: Record<string, string | string[]> = Object.fromEntries(response.headers);
        const cookies = response.headers.getSetCookie(); if (cookies.length) responseHeaders['set-cookie'] = cookies;
        res.writeHead(response.status, responseHeaders); res.end(Buffer.from(await response.arrayBuffer()));
      } catch { res.writeHead(500); res.end(); }
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    closeServer = () => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    const address = server.address(); assert.ok(address && typeof address === 'object');
    const backend = `http://127.0.0.1:${address.port}`;
    const { chromium } = await import(process.env.HEPIPRO_PLAYWRIGHT_MODULE!);
    const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
    closeBrowser = () => browser.close();
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
    await context.route(`${origin}/**`, async (route: BrowserRoute) => {
      const requested = new URL(route.request().url());
      try { await route.fulfill({ response: await route.fetch({ url: (requested.pathname.startsWith('/v1/auth/') ? backend : frontend) + requested.pathname + requested.search }) }); }
      catch { await route.abort(); }
    });
    const page = await context.newPage();
    const formError = page.locator('form').getByRole('alert');
    const errors: string[] = []; page.on('pageerror', () => errors.push('script-error'));
    const screenshotDir = process.env.HEPIPRO_BROWSER_SCREENSHOT_DIR!; await mkdir(screenshotDir, { recursive: true });
    async function showLogin() { await page.goto(origin + '/login'); await page.getByRole('button', { name: 'Masuk', exact: true }).waitFor({ state: 'visible' }); await page.waitForFunction(() => !document.querySelector<HTMLFieldSetElement>('fieldset')?.disabled); }
    async function fill(index: number, pass = password) { if(await page.getByRole('button',{name:'Gunakan kata sandi',exact:true}).count())await page.getByRole('button',{name:'Gunakan kata sandi',exact:true}).click(); await page.getByLabel('Email', { exact: true }).fill(`login-ui-${index}@example.test`); await page.getByLabel('Kata sandi', { exact: true }).fill(pass); }
    async function sessionStatus() { return page.evaluate(async () => (await fetch('/v1/auth/session')).status); }
    async function logout() { await page.evaluate(async () => { await fetch('/v1/auth/logout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }); }); }

    await t.test('320/390/1440 layout, brand assets, readable controls, keyboard and reduced motion', async () => {
      await showLogin();
      for (const width of [1440, 390, 320]) {
        await page.setViewportSize({ width, height: 1000 });
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `overflow at ${width}`);
        assert.ok(await page.locator('input,button').evaluateAll((nodes: HTMLElement[]) => nodes.every(node => node.getBoundingClientRect().height >= 48)));
        assert.ok(await page.locator('input').evaluateAll((nodes: HTMLElement[]) => nodes.every(node => parseFloat(getComputedStyle(node).fontSize) >= 16)));
        assert.ok(await page.locator('label').evaluateAll((nodes: HTMLElement[]) => nodes.every(node => parseFloat(getComputedStyle(node).fontSize) >= 14)));
        assert.ok(await page.locator('img').evaluateAll((nodes: HTMLImageElement[]) => nodes.every(node => node.complete && node.naturalWidth > 0)));
        assert.ok(await page.locator('main *').evaluateAll((nodes: HTMLElement[]) => nodes.every(node => getComputedStyle(node).animationName === 'none')));
        await page.screenshot({ path: `${screenshotDir}/login-${width}.png`, fullPage: true });
      }
      await page.getByRole('button',{name:'Gunakan kata sandi',exact:true}).click();
      await page.getByLabel('Email', { exact: true }).focus(); await page.keyboard.press('Tab');
      assert.equal(await page.locator('#login-password').evaluate((node: HTMLElement) => node === document.activeElement), true);
      await page.getByLabel('Kata sandi', { exact: true }).fill(password); await page.keyboard.press('Tab'); await page.keyboard.press('Space');
      assert.equal(await page.locator('#login-password').getAttribute('type'), 'text');
      await page.getByRole('button', { name: 'Sembunyikan kata sandi' }).click();
      assert.equal(await page.locator('#login-password').getAttribute('type'), 'password');
      assert.equal(await page.getByText('Lupa kata sandi?', { exact: true }).count(), 0);
      assert.equal(await page.getByLabel('Ingat saya', { exact: true }).count(), 0);
    });
    await t.test('loading blocks duplicate submits and wrong credentials produce safe accessible error', async () => {
      await fill(0, 'incorrect-synthetic-password');
      let release: (() => void) | undefined;
      const gate = new Promise<void>(resolve => { release = resolve; });
      let calls = 0;
      await page.route('**/v1/auth/login', async (route: BrowserRoute) => { calls++; await gate; await route.fallback(); });
      await page.getByRole('button', { name: 'Masuk', exact: true }).click();
      try {
        await page.getByRole('button', { name: 'Memproses…', exact: true }).waitFor();
        assert.equal(await page.getByLabel('Email', { exact: true }).isDisabled(), true);
        assert.equal(await page.getByRole('button', { name: 'Memproses…', exact: true }).isDisabled(), true);
        await page.locator('form').evaluate((form: HTMLElement) => { form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
      } finally { release!(); }
      await formError.filter({ hasText: 'Email atau kata sandi' }).waitFor();
      assert.equal(calls, 1); assert.match(await formError.innerText(), /Email atau kata sandi/);
      assert.equal(await formError.evaluate((node: HTMLElement) => node === document.activeElement), true);
      assert.equal(await sessionStatus(), 401);
      await page.unroute('**/v1/auth/login');
      await page.screenshot({ path: `${screenshotDir}/login-error-320.png`, fullPage: true });
    });
    await t.test('member login uses secure server cookies and verified server session', async () => {
      await fill(0); await page.getByRole('button', { name: 'Masuk', exact: true }).click();
      await page.waitForURL(origin + '/dashboard'); assert.equal(await sessionStatus(), 200);
      const cookie = (await context.cookies()).find((cookie: { name: string }) => cookie.name === '__Host-hepipro-session')!;
      assert.equal(cookie.secure, true); assert.equal(cookie.httpOnly, true); assert.equal(cookie.sameSite, 'Strict');
      assert.equal(await page.evaluate(() => document.cookie.includes('__Host-hepipro-session')), false);
      await page.goto(origin + '/login'); await page.waitForURL(origin + '/dashboard');
      await logout(); assert.equal(await sessionStatus(), 401);
    });
    await t.test('Superadmin cannot pass MFA with password or wrong/expired code; successful OTP is single-use', async () => {
      await showLogin(); await fill(1); await page.getByRole('button', { name: 'Masuk', exact: true }).click();
      await page.getByRole('heading', { name: 'Verifikasi keamanan' }).waitFor();
      await page.getByRole('status').filter({ hasText: 'telah dikirim' }).waitFor();
      assert.equal(await sessionStatus(), 403);
      const sent = messages.at(-1)!; const wrong = sent.code === '000000' ? '111111' : '000000';
      await page.getByLabel('Kode verifikasi', { exact: true }).fill(wrong);
      await page.getByRole('button', { name: 'Verifikasi & Masuk' }).click(); await formError.waitFor();
      assert.equal(await sessionStatus(), 403); assert.equal(page.url(), origin + '/login');
      await pool!.query("UPDATE otp_challenges SET created_at=created_at-interval '6 minutes',expires_at=clock_timestamp()-interval '1 second' WHERE id=$1", [sent.challengeId]);
      await page.getByLabel('Kode verifikasi', { exact: true }).fill(sent.code);
      await page.getByRole('button', { name: 'Verifikasi & Masuk' }).click(); await formError.waitFor();
      assert.equal(await sessionStatus(), 403);
      await pool!.query("UPDATE otp_challenges SET created_at=created_at-interval '1 minute' WHERE id=$1", [sent.challengeId]);
      await page.getByRole('button', { name: 'Kirim ulang kode' }).click();
      await page.getByRole('status').filter({ hasText: 'telah dikirim' }).waitFor();
      const latest = messages.at(-1)!; assert.notEqual(latest.challengeId, sent.challengeId);
      await page.getByLabel('Percayai perangkat ini').check();
      await page.getByLabel('Kode verifikasi', { exact: true }).fill(latest.code);
      await page.screenshot({ path: `${screenshotDir}/login-mfa-320.png`, fullPage: true, mask: [page.locator('#login-code')] });
      await page.getByRole('button', { name: 'Verifikasi & Masuk' }).click(); await page.waitForURL(origin + '/superadmin');
      assert.equal(await sessionStatus(), 200);
      const replay = await page.evaluate(async (input: { challengeId: string; code: string; rememberDevice: boolean }) => (await fetch('/v1/auth/mfa/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) })).status, { challengeId: latest.challengeId, code: latest.code, rememberDevice: true });
      assert.notEqual(replay, 200);
    });
    await t.test('Trusted Device skips later login MFA only while server policy permits; revoked device requires MFA', async () => {
      await logout(); await showLogin(); await fill(1); await page.getByRole('button', { name: 'Masuk', exact: true }).click();
      await page.waitForURL(origin + '/superadmin'); assert.equal(await sessionStatus(), 200);
      const session = await page.evaluate(async () => (await fetch('/v1/auth/session')).json()); assert.equal(session.mfaMethod, 'trusted_device');
      await pool!.query("UPDATE trusted_devices SET revoked_at=clock_timestamp(),revoked_by=$1,revoke_reason='Isolated browser revoke' WHERE member_id=$1", [ids[1].id]);
      await logout(); await showLogin(); await fill(1); await page.getByRole('button', { name: 'Masuk', exact: true }).click();
      await page.getByRole('heading', { name: 'Verifikasi keamanan' }).waitFor();
      assert.equal(await sessionStatus(), 403);
      await page.getByRole('button', { name: 'Gunakan akun lain', exact: true }).click();
      await page.getByRole('heading', { name: 'Masuk ke akun Anda' }).waitFor(); assert.equal(await sessionStatus(), 401);
    });
    await t.test('provider failure never claims OTP sent or activates session; UI offers safe retry', async () => {
      unavailableDelivery = true; await fill(1); await page.getByRole('button', { name: 'Masuk', exact: true }).click();
      await page.getByRole('heading', { name: 'Verifikasi keamanan' }).waitFor(); await formError.waitFor();
      assert.equal(await page.getByRole('status').filter({ hasText: 'telah dikirim' }).count(), 0);
      assert.equal(await page.getByRole('button', { name: 'Verifikasi & Masuk' }).isDisabled(), true);
      assert.equal(await sessionStatus(), 403);
      await page.getByRole('button', { name: 'Kirim kode verifikasi', exact: true }).waitFor();
      await page.getByRole('button', { name: 'Gunakan akun lain', exact: true }).click();
      await page.getByRole('heading', { name: 'Masuk ke akun Anda' }).waitFor();
      unavailableDelivery = false;
    });
    await t.test('safe network/rate-limit errors, no horizontal overflow or browser errors, registration stays unavailable', async () => {
      await page.route('**/v1/auth/login', (route: BrowserRoute) => route.fulfill({ status: 429, contentType: 'application/json', body: '{"error":"untrusted <script>details</script>"}' }));
      await fill(0); await page.getByRole('button', { name: 'Masuk', exact: true }).click(); await formError.filter({ hasText: 'Terlalu banyak' }).waitFor();
      assert.equal(await page.getByText('untrusted', { exact: false }).count(), 0); assert.equal(await sessionStatus(), 401);
      await page.unroute('**/v1/auth/login');
      await page.route('**/v1/auth/login', (route: BrowserRoute) => route.abort());
      await page.getByRole('button', { name: 'Masuk', exact: true }).click(); await formError.filter({ hasText: 'Koneksi terputus' }).waitFor();
      await page.unroute('**/v1/auth/login');
      assert.deepEqual(errors, []);
      const registration = await page.request.post(frontend + '/v1/membership/register-with-voucher', {
        headers: { 'Idempotency-Key': randomBytes(16).toString('hex') },
        data: { sponsorCode: 'HP001', packageCode: 'TEST-REG', voucherCode: randomBytes(32).toString('base64url') },
      }); assert.equal(registration.status(), 503);
    });
    await context.close();
  } finally {
    await closeBrowser?.(); await closeServer?.(); await pool?.end();
    if (schema) { await admin.query('ROLLBACK'); await admin.query('SET search_path TO public'); await admin.query(`DROP SCHEMA ${schema} CASCADE`); }
    await admin.end();
  }
});
