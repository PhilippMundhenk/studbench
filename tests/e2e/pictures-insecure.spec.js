// Part pictures over plain http on a LAN name (#154): not a secure context, yet the pictures are drawn
// and kept in IndexedDB (no Cache Storage, no service worker). The name is mapped to 127.0.0.1 in Chromium.
import { test, expect, LOAD } from './fixtures.js';
import { manyPartsLibrary } from '../helpers/many-parts.js';
import { COUNT, TABLET, open, stats, openTechnic } from './pictures-steps.js';
import { PORT } from '../../playwright.config.js';

test.use({
  ...TABLET,
  baseURL: `http://studbench.test:${PORT}`,
  launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--host-resolver-rules=MAP studbench.test 127.0.0.1'] },
});

test('the pictures are drawn and kept without a secure context', async ({ page }) => {
  const library = manyPartsLibrary(COUNT);
  await open(page, library, { config: { pictureWarmup: 'off' } });
  expect(await page.evaluate(() => window.isSecureContext)).toBe(false);
  await openTechnic(page);
  expect((await stats(page)).renders).toBeGreaterThan(0);
  await page.evaluate(() => window.studbench.palette.previewer.flush());
  await page.reload();
  await expect.poll(() => page.evaluate(() => window.studbench.partIndex?.length ?? 0), LOAD).toBe(library.count);
  await openTechnic(page);
  expect((await stats(page)).renders).toBe(0);
});
