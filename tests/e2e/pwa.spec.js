import { test, expect, ready, axe } from './fixtures.js';

test.use({ serviceWorkers: 'allow' });

test('the app is installable and works offline after one visit; it says when it is offline', async ({ page, context }) => {
  await ready(page);
  await expect(page.locator('#http-note')).toBeHidden(); // a secure context: no note about plain http (#101)
  const manifest = await page.evaluate(() => fetch(document.querySelector('link[rel="manifest"]').href).then((r) => r.json()));
  expect(manifest).toMatchObject({ name: 'Studbench', display: 'standalone', start_url: './' });
  expect(manifest.icons.some((i) => i.sizes === '512x512' && i.purpose === 'maskable')).toBe(true);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  // the worker keeps every file the page loaded, not only the first few
  await expect.poll(() => page.evaluate(async () => !!(await caches.match('js/editor.js')) && !!(await caches.match('vendor/three/three.module.js')))).toBe(true);
  await context.setOffline(true);
  await expect(page.locator('#offline-note')).toBeVisible();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-ready', 'true');
  await expect(page.locator('#offline-note')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.studbench.view.frames)).toBeGreaterThan(0);
  await axe(page);
  await context.setOffline(false);
  await expect(page.locator('#offline-note')).toBeHidden();
});

test('a new version is offered with a Reload button that tells the waiting worker to take over', async ({ page }) => {
  await ready(page);
  await expect(page.locator('#update-banner')).toBeHidden();
  await page.evaluate(() => {
    window.__posted = [];
    window.studbench.pwa.offer({ postMessage: (m) => window.__posted.push(m) });
  });
  await expect(page.locator('#update-banner')).toBeVisible();
  await expect(page.locator('#update-banner')).toContainText('A new version of Studbench is ready.');
  await axe(page);
  await page.getByRole('button', { name: 'Reload' }).click();
  expect(await page.evaluate(() => window.__posted)).toEqual([{ type: 'skip-waiting' }]);
  await expect(page.getByRole('button', { name: 'Reload' })).toBeDisabled();
});
