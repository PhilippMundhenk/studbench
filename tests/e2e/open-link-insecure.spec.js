// Opening a set's model by a link (#146) over plain http on a LAN name: not a secure context, as at home.
// The name is mapped to 127.0.0.1 inside Chromium; the simulated Studstash allows that origin.
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test, expect, ready, drawn, LOAD } from './fixtures.js';
import { FIXTURE_LIBRARY } from '../helpers/zip.js';
import { PORT, STUDSTASH_PORT } from '../../playwright.config.js';

test.use({
  baseURL: `http://studbench.test:${PORT}`,
  launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--host-resolver-rules=MAP studbench.test 127.0.0.1'] },
});

const SIM = `http://127.0.0.1:${STUDSTASH_PORT}`;
const CASTLE = readFileSync(resolve(import.meta.dirname, '../fixtures/models/castle.mpd'), 'utf8');

test('over plain http on a LAN name a set model opens from Studstash (#146)', async ({ page }) => {
  await page.request.post(`${SIM}/__setup`, { data: { origins: [`http://studbench.test:${PORT}`], models: { 'lego/6080 1': { text: CASTLE, name: 'castle.mpd' } } } });
  await page.route('**/config.json', (route) => route.fulfill({ json: { studstashUrl: `${SIM}/` } }));
  await page.route('**/ldraw/**', (route) => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname.replace(/^\/ldraw\//, ''));
    try {
      return route.fulfill({ status: 200, contentType: 'text/plain', body: readFileSync(join(FIXTURE_LIBRARY, path)) });
    } catch {
      return route.fulfill({ status: 404, body: 'Not found' });
    }
  });
  await ready(page, `/?open=${encodeURIComponent(`${SIM}/model-api.php?action=file&id=lego%2F6080&n=1`)}`);
  expect(await page.evaluate(() => window.isSecureContext)).toBe(false);
  await expect(page.locator('html')).toHaveAttribute('data-opened', 'opened', LOAD);
  await expect.poll(() => drawn(page), LOAD).toBe(5);
  await expect(page.locator('#file-report-credit')).toContainText('Model by Ann Builder');
});
