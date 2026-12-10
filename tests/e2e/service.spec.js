// Public service mode (#111, ADR 0006): config.json says mode "service"; the page then needs and
// uses nothing from the server except the page and the parts library.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, ready, axe, action, LOAD } from './fixtures.js';
import { FIXTURE_LIBRARY } from '../helpers/zip.js';

const SERVICE = { mode: 'service', studstashUrl: 'http://studstash.example/', sharedModels: true, kids: { pin: '1234' } };

async function start(page, { config = SERVICE, library = true } = {}) {
  const apiCalls = [];
  page.on('request', (request) => { if (/\/api\//.test(new URL(request.url()).pathname)) apiCalls.push(request.url()); });
  await page.route('**/config.json', (route) => route.fulfill({ json: config }));
  if (library) {
    await page.route('**/ldraw/**', (route) => {
      const path = decodeURIComponent(new URL(route.request().url()).pathname.replace(/^\/ldraw\//, ''));
      try {
        return route.fulfill({ status: 200, contentType: 'text/plain', body: readFileSync(join(FIXTURE_LIBRARY, path)) });
      } catch {
        return route.fulfill({ status: 404, body: 'Not found' });
      }
    });
  }
  await ready(page);
  await expect(page.locator('html')).toHaveAttribute('data-library', library ? 'server' : 'none', LOAD);
  return apiCalls;
}

test('service mode switches every server feature off, whatever config.json says', async ({ page }) => {
  const apiCalls = await start(page);
  await expect(page.locator('html')).toHaveAttribute('data-mode', 'service');
  const config = await page.evaluate(() => window.studbench.config);
  expect(config).toMatchObject({ mode: 'service', ldrawLibraryUrl: 'ldraw/', studstashUrl: '', sharedModels: false, kids: { pin: '' } });
  await expect(page.locator('#studstash-link')).toBeHidden();
  await expect(page.locator('#studstash-send')).toBeHidden();
  await expect(page.locator('#studstash-box')).toBeHidden();
  expect(await page.evaluate(() => window.studbench.shared.state)).toBe('off');
  expect(apiCalls).toEqual([]);
});

test('models stay in the browser and as files: kept, survive a reload, saved as a file, no server call', async ({ page }) => {
  const apiCalls = await start(page);
  await page.evaluate(() => window.studbench.editor.model.add({ part: '3001.dat', colour: 4, position: { x: 0, y: -24, z: 0 } }));
  await page.getByLabel('Model name').fill('Tower');
  await action(page, 'Gallery');
  await expect(page.locator('#gallery-panel')).toContainText('Your models stay in this browser', { useInnerText: true });
  await page.getByRole('button', { name: 'Keep current' }).click();
  await expect(page.locator('#gallery-list .gallery-name')).toHaveText(['Tower']);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-ready', 'true');
  await action(page, 'Gallery');
  await expect(page.locator('#gallery-list .gallery-name')).toHaveText(['Tower']);
  const [download] = await Promise.all([page.waitForEvent('download'), action(page, 'Save .ldr')]);
  expect(readFileSync(await download.path(), 'utf8')).toContain('3001.dat');
  expect(apiCalls).toEqual([]);
});

test('a kids profile has no PIN in service mode (the browser cannot keep a secret)', async ({ page }) => {
  const apiCalls = await start(page);
  expect(await page.evaluate(() => window.studbench.pin.header)).toBeFalsy();
  expect(await page.evaluate(() => window.studbench.pin.require())).toBe(true);
  expect(apiCalls).toEqual([]);
});

test('without a library the panel offers complete.zip only and never asks the server to download', async ({ page }) => {
  const apiCalls = await start(page, { library: false });
  await expect(page.locator('#library-panel')).toBeVisible();
  await expect(page.locator('#library-download')).toBeHidden();
  await expect(page.locator('#library-open')).toBeVisible();
  await expect(page.locator('#library-panel')).toContainText('keeps nothing for you on the server', { useInnerText: true });
  expect(apiCalls).toEqual([]);
});

test('the About panel says what is stored where and that nothing is logged; axe clean', async ({ page }) => {
  await start(page);
  await page.locator('.menu summary').click();
  await page.locator('#menu-about').click();
  const about = page.locator('#about-panel');
  await expect(about).toBeVisible();
  await expect(about).toContainText('stay in this browser', { useInnerText: true });
  await expect(about).toContainText('does not log what you build', { useInnerText: true });
  await expect(about).not.toContainText('shared folder', { useInnerText: true });
  // a server that hands out the library hands out its licence texts too, and About links them (#149)
  for (const name of ['CAreadme.txt', 'CAlicense.txt', 'CAlicense4.txt']) {
    const link = about.locator('p[data-only="service"]').getByRole('link', { name, exact: true });
    await expect(link).toHaveAttribute('href', `ldraw/${name}`);
    expect(await page.evaluate((url) => fetch(url).then((res) => res.status), await link.getAttribute('href')), name).toBe(200);
  }
  await expect(about).toContainText('LDraw is a trademark owned and licensed by the Estate of James Jessiman.');
  await expect(about).toContainText('the names in other languages were translated by Studbench');
  await axe(page);
  await page.keyboard.press('Escape');
  await expect(about).toBeHidden();
});

test('home mode keeps the download button and the home texts', async ({ page }) => {
  await start(page, { config: {}, library: false });
  await expect(page.locator('html')).toHaveAttribute('data-mode', 'home');
  await expect(page.locator('#library-download')).toBeVisible();
  await page.locator('.menu summary').click();
  await page.locator('#menu-about').click();
  await expect(page.locator('#about-panel')).toContainText('shared folder', { useInnerText: true });
  await expect(page.locator('#about-panel')).not.toContainText('does not log what you build', { useInnerText: true });
  await expect(page.locator('#about-panel').getByRole('link', { name: 'CAlicense4.txt' })).toBeHidden();
});

test('the links to the licence texts follow the place the library is served from', async ({ page }) => {
  await start(page, { config: { mode: 'service', ldrawLibraryUrl: 'parts-library/' }, library: false });
  await page.locator('.menu summary').click();
  await page.locator('#menu-about').click();
  await expect(page.locator('#about-panel p[data-only="service"]').getByRole('link', { name: 'CAreadme.txt', exact: true })).toHaveAttribute('href', 'parts-library/CAreadme.txt');
});

test('a wrong mode in config.json is ignored with a warning', async ({ page }) => {
  const messages = [];
  page.on('console', (msg) => { if (msg.type() === 'warning') messages.push(msg.text()); });
  await start(page, { config: { mode: 'public' }, library: false });
  await expect(page.locator('html')).toHaveAttribute('data-mode', 'home');
  expect(messages.join('\n')).toContain('"mode" must be');
});
