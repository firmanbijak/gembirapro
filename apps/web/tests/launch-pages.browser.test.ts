import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import test from 'node:test';

const frontend = process.env.HEPIPRO_BROWSER_APP_URL;
test('Launch candidate: public pages, security headers, navigation and closed business gates', {
  skip: !frontend || !process.env.HEPIPRO_PLAYWRIGHT_MODULE, timeout: 90_000,
}, async t => {
  const { chromium } = await import(process.env.HEPIPRO_PLAYWRIGHT_MODULE!);
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
    const page = await context.newPage();
    const errors: string[] = []; page.on('pageerror', () => errors.push('browser-script-error'));
    const directory = process.env.HEPIPRO_BROWSER_SCREENSHOT_DIR!;
    await mkdir(directory, { recursive: true });
    await t.test('premium landing at 320/390/1440, real assets, readable text and touch targets', async () => {
      const response = await page.goto(frontend + '/');
      assert.equal(response.status(), 200);
      const headers: Record<string, string> = await response.allHeaders();
      assert.equal(headers['x-content-type-options'], 'nosniff');
      assert.equal(headers['x-frame-options'], 'DENY');
      assert.equal(headers['referrer-policy'], 'no-referrer');
      assert.equal(headers['x-powered-by'], undefined);
      assert.ok(headers['permissions-policy'].includes('camera=()'));
      assert.equal(await page.getByRole('heading', { level: 1 }).count(), 1);
      assert.doesNotMatch(await page.locator('body').innerText(), /sedang dibangun|coming soon|fixture|\btrial\b|\bdemo\b/i);
      for (const width of [1440, 390, 320]) {
        await page.setViewportSize({ width, height: 1000 });
        await page.locator('footer').scrollIntoViewIfNeeded();
        await page.waitForFunction(() => [...document.images].every(image => image.complete && image.naturalWidth > 0));
        await page.evaluate(() => scrollTo(0, 0));
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'landing overflow at ' + width);
        assert.ok(await page.locator('article p').evaluateAll((nodes: HTMLElement[]) => nodes.every(node => parseFloat(getComputedStyle(node).fontSize) >= 16)));
        assert.ok(await page.locator('a:visible').evaluateAll((nodes: HTMLElement[]) => nodes.every(node => node.getBoundingClientRect().height >= 48)));
        await page.screenshot({ path: directory + '/home-' + width + '.png', fullPage: true });
      }
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Langsung ke konten');
    });
    await t.test('one-domain login/registration navigation; missing official documents never become fake legal text', async () => {
      await page.getByRole('link', { name: 'Masuk ke HepiPro' }).click();
      await page.waitForURL(frontend + '/login');
      await page.getByRole('heading', { name: 'Masuk ke akun Anda' }).waitFor();
      await page.goto(frontend + '/'); await page.getByRole('link', { name: 'Daftar Member', exact: true }).click();
      await page.getByRole('heading', { name: 'Mulai perjalananmu di HepiPro' }).waitFor();
      for (const route of ['/syarat-keanggotaan', '/kebijakan-privasi']) {
        await page.goto(frontend + route);
        await page.getByText('Dokumen resmi belum tersedia atau belum disahkan. Pendaftaran belum dapat diaktifkan.').waitFor();
      }
      assert.equal((await page.request.get(frontend + '/trial')).status(), 404);
    });
    await t.test('private routes reveal no data without a session; referral never exposes sponsor wallet', async () => {
      for (const [route, heading] of [['/dashboard', 'Member Area'], ['/dashboard/crm', 'CRM Member'], ['/superadmin', 'Pusat Operasional']]) {
        await page.goto(frontend + route);
        await page.getByRole('heading', { name: heading, exact: true }).waitFor();
        assert.equal(await page.locator('input').count(), 0);
      }
      for (const route of ['/dashboard', '/superadmin']) {
        await page.goto(frontend + route);
        assert.equal(await page.getByRole('link', { name: /Masuk/ }).getAttribute('href'), '/login');
      }
      await page.goto(frontend + '/hp001');
      assert.equal(await page.getByText('Mulai bersama HepiPro').count(), 1);
      assert.equal(await page.locator('input[type=checkbox]').count(), 0);
      const closed = await page.request.post(frontend + '/v1/membership/register-with-voucher', {
        headers: { 'Idempotency-Key': 'isolated-launch-closed-probe' },
        data: { sponsorCode: 'HP001', packageCode: 'TEST-REG', voucherCode: 'isolated-nonexistent-voucher-code' },
      });
      assert.equal(closed.status(), 503);
      assert.deepEqual(errors, []);
    });
    await context.close();
  } finally { await browser.close(); }
});
