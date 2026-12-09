// Plain http on the home network (#95): a host name that is not localhost is not a secure context, so
// crypto.subtle, service workers and other secure-context APIs are missing. The app must still load the
// server's parts library and place parts. The name is mapped to 127.0.0.1 inside Chromium.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, ready } from './fixtures.js';
import { FIXTURE_LIBRARY } from '../helpers/zip.js';
import { start, guard, openMenu } from './guard.js';
import { PORT } from '../../playwright.config.js';

test.use({
  baseURL: `http://studbench.test:${PORT}`,
  launchOptions: {
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--host-resolver-rules=MAP studbench.test 127.0.0.1'],
  },
});

test('over plain http on a LAN name the server library loads and a part can be placed', async ({ page }) => {
  await page.route('**/ldraw/**', (route) => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname.replace(/^\/ldraw\//, ''));
    try {
      return route.fulfill({ status: 200, contentType: 'text/plain', body: readFileSync(join(FIXTURE_LIBRARY, path)) });
    } catch {
      return route.fulfill({ status: 404, body: 'Not found' });
    }
  });
  await ready(page);
  expect(await page.evaluate(() => ({ secure: window.isSecureContext, subtle: !!globalThis.crypto?.subtle, sw: 'serviceWorker' in navigator })))
    .toEqual({ secure: false, subtle: false, sw: false });
  await expect(page.locator('html')).toHaveAttribute('data-library', 'server');
  await expect(page.locator('#library-state')).toHaveText('on the server');
  // offline use and installing need https: the menu says so in plain words (#101)
  await page.locator('.menu summary').click();
  await expect(page.locator('#http-note')).toBeVisible();
  await expect(page.locator('#http-note')).toContainText('open it over https');
  await page.locator('.menu summary').click();

  await page.locator('.part-tile[data-part="3001.dat"]').click();
  await expect.poll(() => page.evaluate(() => {
    const { state } = window.studbench.editor;
    return state.mode === 'placing' && !!state.ghost;
  })).toBe(true);
  const p = await page.evaluate(() => window.studbench.editor.screenPoint({ x: 5, y: 0, z: 5 }));
  await page.mouse.move(p.x, p.y, { steps: 2 });
  await expect(page.locator('#ghost-status')).toHaveText('fits here');
  await page.mouse.down();
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => window.studbench.editor.objects.size)).toBe(1);
  await expect(page.locator('#edit-status')).toContainText('Placed Brick 2 x 4');
});

test('over plain http the part names come in the interface language and kids mode shows its picture groups (#98)', async ({ page }) => {
  await page.route('**/ldraw/**', (route) => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname.replace(/^\/ldraw\//, ''));
    try {
      return route.fulfill({ status: 200, contentType: 'text/plain', body: readFileSync(join(FIXTURE_LIBRARY, path)) });
    } catch {
      return route.fulfill({ status: 404, body: 'Not found' });
    }
  });
  await page.addInitScript(() => {
    localStorage.setItem('studbench.language', JSON.stringify({ p1: 'de' }));
    localStorage.setItem('studbench.profiles', JSON.stringify({ active: 'p1', list: [{ id: 'main', name: 'Family', kids: false }, { id: 'p1', name: 'Mia', kids: true }] }));
  });
  await ready(page);
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  await expect(page.locator('html')).toHaveAttribute('data-kids', 'true');
  await expect(page.locator('html')).toHaveAttribute('data-library', 'server');
  await page.locator('.group-tile[data-group="bricks"]').click();
  await expect(page.locator('.part-tile[data-part="3001.dat"]')).toHaveAttribute('aria-pressed', /true|false/);
  await expect(page.locator('.part-tile[data-part="3001.dat"] .part-name')).toHaveText('Stein 2 x 4');
  await page.locator('#colour-swatches .swatch[data-colour="1"]').click();
  await expect(page.locator('#colour-swatches .swatch[data-colour="1"]')).toHaveAttribute('aria-label', 'Blau');
});

test.describe('the layout guard on a phone (#101)', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('the phone screens keep their controls free over plain http, and the menu says what needs https', async ({ page }) => {
    await start(page);
    expect(await page.evaluate(() => window.isSecureContext)).toBe(false);
    await guard(page, 'build view over http');
    await openMenu(page);
    await expect(page.locator('#http-note')).toBeVisible();
    await guard(page, 'menu over http');
  });

  test('over plain http a finger places parts, ends with Done, selects by a tap and deletes from the context bar (#132)', async ({ page }) => {
    await start(page);
    expect(await page.evaluate(() => window.isSecureContext)).toBe(false);
    const cdp = await page.context().newCDPSession(page);
    const tap = async ({ x, y }) => {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 0 }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    const size = () => page.evaluate(() => window.studbench.editor.model.size);
    const until = (fn, read, wanted) => expect(async () => { if ((await read()) !== wanted) await fn(); expect(await read()).toBe(wanted); }).toPass({ timeout: 15000 });
    const before = await size();
    await page.locator('.part-tile[data-part="3001.dat"]').first().tap();
    await expect.poll(() => page.evaluate(() => window.studbench.editor.state.mode)).toBe('placing');
    await page.evaluate(() => document.getElementById('workspace').scrollIntoView({ block: 'center' }));
    const spot = await page.evaluate(() => window.studbench.editor.screenPoint({ x: 0, y: 0, z: 140 }));
    await until(() => tap(spot), size, before + 1); // a tap places at the finger (#136)
    await until(() => page.locator('#place-done').tap(), () => page.evaluate(() => window.studbench.editor.state.mode), 'idle');
    const id = await page.evaluate(() => Math.max(...window.studbench.editor.model.parts.map((p) => p.id)));
    const top = await page.evaluate((i) => window.studbench.editor.screenPoint(window.studbench.editor.model.get(i).position), id);
    await until(() => tap(top), () => page.evaluate(() => window.studbench.editor.state.selected), id);
    await expect(page.locator('#touch-bar')).toBeVisible();
    await until(() => page.locator('#touch-bar [data-action="remove"]').tap(), size, before);
    await until(() => page.locator('#touch-bar [data-action="undo"]').tap(), size, before + 1);
  });
});
