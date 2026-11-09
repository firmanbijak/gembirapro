import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdir } from 'node:fs/promises';
import { SESSION_COOKIE } from '../../lib/auth/primitives.ts';
import { handleCrm, handleReferralCapture } from '../../lib/crm/http.ts';
import { handleAuth } from '../../lib/auth/http.ts';
import type { createMemberCrm } from '../../lib/crm/service.ts';
import type { createReferralCapture } from '../../lib/crm/capture.ts';
import type { createLoginService } from '../../lib/auth/service.ts';
import { createCrmPrograms } from '../../lib/crm/programs.ts';
import { handleCrmPrograms } from '../../lib/crm/program-http.ts';
type Actor = { id: string; code: string; cookie: string };

// Real service/session/OTP fixtures on a disposable schema; never reachable from runtime.
export async function testCrmBrowser(input: {
  service: ReturnType<typeof createMemberCrm>; capture: ReturnType<typeof createReferralCapture>; auth: ReturnType<typeof createLoginService>;
  owner: Actor; other: Actor; sa: Actor; messages: { code: string; challengeId: string; destination: string }[];
}) {
  const origin = 'https://hepipro.test', frontend = process.env.HEPIPRO_BROWSER_APP_URL!;
  const programs = createCrmPrograms(input.auth);
  const server = createServer(async (req, res) => {
    try {
      const chunks: Buffer[] = []; for await (const chunk of req) chunks.push(Buffer.from(chunk));
      const headers = new Headers(); for (const [key, value] of Object.entries(req.headers)) if (value) headers.set(key, Array.isArray(value) ? value.join(';') : value);
      const request = new Request(origin + req.url, { method: req.method, headers, body: req.method === 'POST' ? Buffer.concat(chunks) : undefined });
      const response = req.url?.startsWith('/v1/crm/programs') ? await handleCrmPrograms(request, () => ({ service: programs, origin }))
        : req.url?.startsWith('/v1/crm/referral') ? await handleReferralCapture(request, () => ({ service: input.capture, origin, contextSeconds: 900 }))
        : req.url?.startsWith('/v1/auth/logout') ? await handleAuth(request, 'logout', () => ({ service: input.auth, origin }))
        : await handleCrm(request, () => ({ service: input.service, origin }));
      res.writeHead(response.status, Object.fromEntries(response.headers)); res.end(Buffer.from(await response.arrayBuffer()));
    } catch { res.writeHead(500); res.end(); }
  });
  await new Promise<void>(resolve => server.listen(Number(process.env.HEPIPRO_CRM_FIXTURE_PORT), '127.0.0.1', resolve));
  const address = server.address(); assert.ok(address && typeof address === 'object'); const backend = `http://127.0.0.1:${address.port}`;
  const { chromium } = await import(process.env.HEPIPRO_PLAYWRIGHT_MODULE!);
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, permissions: ['clipboard-read', 'clipboard-write'] });
    await context.route(`${origin}/**`, async (route: { request(): { url(): string }; fetch(opts: unknown): Promise<unknown>; fulfill(opts: unknown): Promise<void>; abort(): Promise<void> }) => {
      const requested = new URL(route.request().url());
      const target = requested.pathname.startsWith('/v1/crm') || requested.pathname.startsWith('/v1/auth/logout') ? backend : frontend;
      try { await route.fulfill({ response: await route.fetch({ url: target + requested.pathname + requested.search }) }); }
      catch { await route.abort(); }
    });
    async function session(actor: Actor) {
      await context.clearCookies(); await context.addCookies([{ name: SESSION_COOKIE, value: actor.cookie.slice(SESSION_COOKIE.length + 1), domain: 'hepipro.test', path: '/', secure: true, httpOnly: true, sameSite: 'Strict' }]);
    }
    await session(input.owner); const page = await context.newPage(), errors: string[] = [];
    page.on('pageerror', () => errors.push('browser-script-error'));
    await page.goto(origin + '/dashboard/crm'); await page.getByRole('heading', { name: 'CRM Saya', exact: true }).waitFor();
    await page.getByRole('button',{name:'Follow-Up Hari Ini',exact:false}).waitFor();
    await page.getByRole('heading',{name:'Aktivitas hari ini',exact:true}).waitFor();
    await page.getByRole('button',{name:'Closing & Mulai Bisnis',exact:false}).click();
    await page.getByRole('button',{name:'Mulai cari prospek',exact:true}).waitFor();
    await page.getByRole('button',{name:'Follow-Up Hari Ini',exact:false}).click();
    assert.equal(await page.locator('main').evaluate((el: HTMLElement) => getComputedStyle(el.parentElement!).backgroundColor), 'rgb(245, 249, 255)');
    const screenshotDir = process.env.HEPIPRO_BROWSER_SCREENSHOT_DIR!; await mkdir(screenshotDir, { recursive: true });
    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `CRM overflow at ${width}`);
      await page.screenshot({ path: `${screenshotDir}/crm-${width}.png`, fullPage: true });
    }
    await page.getByRole('button',{name:'Cari & Undang Prospek',exact:false}).click();
    await page.getByLabel('Nama prospek', { exact: true }).fill('Browser CRM candidate');
    await page.getByLabel('Email prospek', { exact: true }).fill('browser-member@example.test');
    await page.getByRole('button', { name: 'Simpan prospek', exact: true }).click();
    await page.getByRole('heading', { name: 'Browser CRM candidate', exact: true }).waitFor();
    await page.getByText('Ubah tahap prospek',{exact:true}).click();
    await page.getByLabel('Tahap prospek', { exact: true }).selectOption('CONTACTED');
    await page.getByRole('button', { name: 'Simpan tahap', exact: true }).click();
    await page.getByText('Histori aktivitas',{exact:true}).click();
    await page.getByText('Tahap diperbarui', { exact: true }).waitFor();
    await page.getByText('Catatan & jadwal tambahan',{exact:true}).click();
    await page.getByLabel('Catatan interaksi', { exact: true }).fill('Synthetic browser interaction');
    await page.getByRole('button', { name: 'Tambah catatan', exact: true }).click();
    await page.getByText('Synthetic browser interaction', { exact: true }).waitFor();
    await page.getByLabel('Rencana tindak lanjut', { exact: true }).fill('Browser follow-up');
    const past = new Date(Date.now() - 3600000).toISOString().slice(0, 16);
    await page.getByLabel('Waktu follow-up', { exact: true }).fill(past);
    await page.getByRole('button', { name: 'Simpan jadwal', exact: true }).click();
    await page.getByRole('button', { name: 'Selesai follow-up', exact: true }).waitFor();
    await page.getByRole('button',{name:'Follow-Up Hari Ini',exact:false}).click();
    assert.ok(await page.getByText('Perlu ditindaklanjuti', { exact: true }).count());
    await page.getByRole('button', { name: 'Selesai follow-up', exact: true }).click();
    await page.getByText('Follow-up selesai', { exact: true }).waitFor();
    await page.getByText('Draf pesan pribadi',{exact:true}).click();
    await page.getByLabel('Jenis template', { exact: true }).selectOption('NURTURING');
    await page.getByLabel('Judul template', { exact: true }).fill('Browser-only template');
    await page.getByLabel('Isi template', { exact: true }).fill('Synthetic browser draft {referral}');
    await page.getByRole('button', { name: 'Simpan template', exact: true }).click();
    await page.getByText(`Synthetic browser draft https://hepipro.com/${input.owner.code.toLowerCase()}`, { exact: true }).waitFor();
    await page.getByRole('button',{name:'Cari & Undang Prospek',exact:false}).click();
    await page.getByRole('button', { name: 'Salin link referral', exact: true }).click();
    await page.getByRole('status').filter({ hasText: 'Disalin.' }).waitFor();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), `https://hepipro.com/${input.owner.code.toLowerCase()}`);
    const lead = (await input.service.read(input.owner.cookie)).leads.find(l => l.email === 'browser-member@example.test')!;
    assert.equal((await input.service.detail(input.owner.cookie, lead.id)).lead.stage, 'CONTACTED');
    assert.equal((await input.service.detail(input.owner.cookie, lead.id)).followups[0].status, 'DONE');
    await page.getByLabel('Respons terakhir', { exact: true }).selectOption('OPT_OUT');
    await page.getByRole('button', { name: 'Catat respons', exact: true }).click();
    await page.getByText('Opt-out · follow-up dihentikan', { exact: true }).waitFor();
    assert.equal((await input.service.detail(input.owner.cookie, lead.id)).lead.stopped, 'OPT_OUT');
    // Real Superadmin session + MFA manages official daily content through the new UI.
    await session(input.sa); await page.goto(origin + '/superadmin/crm');
    await page.getByRole('heading', { name: 'Materi & Jadwal CRM', exact: true }).waitFor();
    await page.getByLabel('Tahap materi', { exact: true }).selectOption('INTERESTED');
    await page.getByRole('button', { name: 'Tambah materi harian', exact: true }).click();
    await page.getByLabel('Judul materi 1', { exact: true }).fill('Browser official daily fixture');
    await page.getByLabel('Isi materi 1', { exact: true }).fill('Test-only {nama_prospek}, bersama {nama_sponsor}: {referral}');
    await page.getByLabel('imageUrl materi 1', { exact: true }).fill('https://media.example.test/synthetic.png');
    await page.getByLabel('videoUrl materi 1', { exact: true }).fill('https://media.example.test/synthetic.mp4');
    await page.getByLabel('linkUrl materi 1', { exact: true }).fill('https://example.test/synthetic');
    await page.getByRole('button', { name: 'Tambah materi harian', exact: true }).click();
    assert.equal(await page.getByLabel('Jeda hari materi 2', { exact: true }).inputValue(), '1');
    await page.getByLabel('Judul materi 2', { exact: true }).fill('Browser tomorrow fixture');
    await page.getByLabel('Isi materi 2', { exact: true }).fill('Synthetic tomorrow material');
    await page.getByRole('checkbox', { name: 'Aktifkan materi tahap ini', exact: true }).check();
    await page.getByLabel('Alasan perubahan materi', { exact: true }).fill('Synthetic isolated browser approval');
    await page.getByRole('button', { name: 'Simpan materi & jadwal', exact: true }).click();
    await page.getByText('Closing · v1 · Aktif', { exact: true }).waitFor();
    await page.getByLabel('Zona waktu', { exact: true }).fill('UTC');
    await page.getByLabel('Jam rangkuman', { exact: true }).fill('09:00');
    await page.getByLabel('Mulai jam tenang', { exact: true }).fill('22:00');
    await page.getByLabel('Akhir jam tenang', { exact: true }).fill('08:00');
    await page.getByLabel('Alasan perubahan pengingat', { exact: true }).fill('Synthetic browser settings only; delivery disabled');
    await page.getByRole('button', { name: 'Simpan Smart Reminder', exact: true }).click();
    await page.getByText(/Versi 1 · Nonaktif · UTC/).waitFor();
    for (const width of [320, 390, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `CRM admin overflow at ${width}`);
      await page.screenshot({ path: `${screenshotDir}/crm-admin-${width}.png`, fullPage: true });
    }
    await session(input.owner); await page.goto(origin + '/dashboard/crm');
    await page.getByText('Ringkasan & pengingat Email',{exact:true}).click();
    const reminderChoice = page.getByRole('checkbox', { name: 'Kirim satu rangkuman aktivitas CRM per hari ke Email akun saya yang terverifikasi.', exact: true });
    await reminderChoice.check();
    await page.waitForFunction(() => ![...document.querySelectorAll('input[type=checkbox]')].some(e => (e as HTMLInputElement).disabled));
    assert.equal((await input.service.read(input.owner.cookie)).reminderPreference.enabled, true);
    await reminderChoice.uncheck();
    await page.waitForFunction(() => ![...document.querySelectorAll('input[type=checkbox]')].some(e => (e as HTMLInputElement).disabled));
    assert.equal((await input.service.read(input.owner.cookie)).reminderPreference.enabled, false);
    await page.getByRole('button',{name:'Cari & Undang Prospek',exact:false}).click();
    await page.getByLabel('Nama prospek', { exact: true }).fill('Browser daily recipient');
    await page.getByLabel('Email prospek', { exact: true }).fill('browser-daily@example.test');
    await page.getByRole('button', { name: 'Simpan prospek', exact: true }).click();
    await page.getByRole('heading', { name: 'Browser daily recipient', exact: true }).waitFor();
    await page.getByText('Ubah tahap prospek',{exact:true}).click();
    await page.getByLabel('Tahap prospek', { exact: true }).selectOption('INTERESTED');
    await page.getByRole('button', { name: 'Simpan tahap', exact: true }).click();
    await page.getByText(`Test-only Browser daily recipient, bersama ${input.owner.code}: https://hepipro.com/${input.owner.code.toLowerCase()}`, { exact: true }).waitFor();
    await page.getByRole('link', { name: 'Lihat gambar', exact: true }).first().waitFor();
    assert.equal(await page.getByRole('link', { name: 'Lihat video', exact: true }).first().getAttribute('href'), 'https://media.example.test/synthetic.mp4');
    await page.setViewportSize({ width: 390, height: 1000 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: `${screenshotDir}/crm-daily-member-390.png`, fullPage: true });
    assert.equal(await page.evaluate(async () => (await fetch('/v1/crm/programs')).status), 403);
    await session(input.other); await page.reload(); await page.getByRole('heading', { name: 'CRM Saya', exact: true }).waitFor();
    assert.equal(await page.getByText('Browser CRM candidate', { exact: true }).count(), 0);
    assert.equal(await page.evaluate(async (id: string) => (await fetch('/v1/crm?leadId=' + id)).status, lead.id), 404);
    await session(input.sa); await page.goto(origin + '/superadmin/crm');
    await page.getByLabel('Tahap materi', { exact: true }).selectOption('PRESENTING');
    for (const [index, category] of ['TRAINING', 'EVENT'].entries()) {
      await page.getByRole('button', { name: 'Tambah materi harian', exact: true }).click();
      await page.getByLabel(`Jenis materi ${index + 1}`, { exact: true }).selectOption(category);
      await page.getByLabel(`Judul materi ${index + 1}`, { exact: true }).fill(`Browser ${category} fixture`);
      await page.getByLabel(`Isi materi ${index + 1}`, { exact: true }).fill('Synthetic supporting material only.');
    }
    await page.getByRole('checkbox', { name: 'Aktifkan materi tahap ini', exact: true }).check();
    await page.getByLabel('Alasan perubahan materi', { exact: true }).fill('Synthetic training/event fixture only');
    await page.getByRole('button', { name: 'Simpan materi & jadwal', exact: true }).click();
    await page.getByText('Presenting · v1 · Aktif', { exact: true }).waitFor();
    await session(input.owner); await page.goto(origin + '/dashboard/crm');
    await page.getByText('Training · Browser TRAINING fixture', { exact: true }).waitFor();
    await page.getByText('Event · Browser EVENT fixture', { exact: true }).waitFor();
    for (const width of [320, 390, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.screenshot({ path: `${screenshotDir}/crm-business-${width}.png`, fullPage: true });
    }
    await context.clearCookies(); await page.goto(`${origin}/${input.owner.code.toLowerCase()}`);
    await page.getByRole('heading', { name: 'Ingin tahu lebih lanjut?', exact: true }).waitFor();
    await page.getByLabel('Nama Anda', { exact: true }).waitFor();
    await page.getByLabel('Nama Anda', { exact: true }).fill('Browser public candidate');
    await page.getByLabel('Email Anda', { exact: true }).fill('browser-public@example.test');
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Minta informasi', exact: true }).click();
    await page.getByLabel('Kode verifikasi Email', { exact: true }).waitFor();
    const code = input.messages.findLast(m => m.destination === 'browser-public@example.test')!.code;
    await page.getByLabel('Kode verifikasi Email', { exact: true }).fill(code);
    await page.getByRole('button', { name: 'Konfirmasi permintaan', exact: true }).click();
    await page.getByRole('status').filter({ hasText: 'Permintaan Anda tersimpan.' }).waitFor();
    assert.equal((await input.service.read(input.owner.cookie)).leads.find(l => l.email === 'browser-public@example.test')!.requested_contact, true);
    assert.equal(await page.evaluate(async () => (await fetch('/v1/crm')).status), 401);
    assert.equal(await page.getByText('PIN Available', { exact: true }).count(), 0);
    for (const width of [320, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `referral overflow at ${width}`);
      await page.screenshot({ path: `${screenshotDir}/crm-referral-${width}.png`, fullPage: true });
    }
    assert.deepEqual(errors, []); await context.close();
  } finally { await browser.close(); await new Promise<void>(resolve => server.close(() => resolve())); }
}
