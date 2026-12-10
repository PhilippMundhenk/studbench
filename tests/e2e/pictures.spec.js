// Part pictures in a large group (#154), kids mode on a tablet: the tiles on screen are drawn first, a
// fast scroll draws what is on screen at the end and drops the rest, a second visit draws nothing (the
// pictures are kept in IndexedDB), a library update draws again, other colours are tinted from one
// render, and it all works over plain http on a LAN name.
import { test, expect, ready, LOAD, frames } from './fixtures.js';
import { manyPartsLibrary } from '../helpers/many-parts.js';
import { PORT } from '../../playwright.config.js';

const COUNT = 400;
const KIDS = JSON.stringify({ active: 'p1', list: [{ id: 'main', name: 'Family', kids: false }, { id: 'p1', name: 'Mia', kids: true }] });
test.use({ viewport: { width: 820, height: 1180 }, hasTouch: true });

async function open(page, library, { config = null } = {}) {
  await page.route('**/ldraw/**', library.handler);
  if (config) await page.route('**/config.json', (route) => route.fulfill({ json: config }));
  await page.addInitScript((k) => { if (!localStorage.getItem('studbench.profiles')) localStorage.setItem('studbench.profiles', k); }, KIDS);
  await ready(page);
  await expect(page.locator('html')).toHaveAttribute('data-library', 'server', LOAD);
  await expect.poll(() => page.evaluate(() => window.studbench.partIndex?.length ?? 0), LOAD).toBe(library.count);
}

const stats = (page) => page.evaluate(() => {
  const s = window.studbench.palette.previewer.stats;
  return { renders: s.renders, tints: s.tints, hits: s.hits, dropped: s.dropped, warm: s.warm, log: [...s.log] };
});

/** The parts of the tiles inside the scroller's view, and whether every one of them has its picture. */
const onScreen = (page) => page.evaluate(() => {
  const box = document.querySelector('.palette-scroll').getBoundingClientRect();
  const tiles = [...document.querySelectorAll('.part-tile')].filter((t) => { const r = t.getBoundingClientRect(); return r.bottom > box.top && r.top < box.bottom; });
  return { parts: tiles.map((t) => t.dataset.part), drawn: tiles.length > 0 && tiles.every((t) => t.dataset.preview === 'ready') };
});
const screenDrawn = async (page) => { await expect.poll(async () => (await onScreen(page)).drawn, LOAD).toBe(true); };

async function openTechnic(page) {
  await page.locator('.group-tile[data-group="technic"]').click();
  await expect(page.locator('.part-tile').first()).toBeVisible();
  await screenDrawn(page);
}

/** Scrolls to the end the way a fast finger does: page after page, without waiting for the pictures. */
async function scrollToEnd(page) {
  await expect.poll(() => page.evaluate(() => {
    const s = document.querySelector('.palette-scroll');
    s.scrollTop = s.scrollHeight;
    return document.querySelectorAll('.part-tile').length;
  }), LOAD).toBe(COUNT + 1);
  await page.evaluate(() => { const s = document.querySelector('.palette-scroll'); s.scrollTop = s.scrollHeight; });
}

test('the tiles on screen are drawn first; a fast scroll draws the end, not what was passed', async ({ page }) => {
  const library = manyPartsLibrary(COUNT);
  await open(page, library, { config: { pictureWarmup: 'off' } });
  await openTechnic(page);
  const first = await stats(page);
  const seen = (await onScreen(page)).parts;
  // only tiles near the view were drawn: what is on screen, and a little ahead
  expect(first.renders).toBeGreaterThanOrEqual(seen.length);
  expect(first.renders).toBeLessThan(60);
  for (const part of seen) expect(first.log).toContain(`15 ${part}`);
  await expect(page.locator('.part-tile[data-preview="waiting"]').first()).toBeAttached(); // further down: the silhouette
  const silhouette = await page.locator('.part-tile[data-preview="waiting"] .part-pic').first().evaluate((el) => getComputedStyle(el, '::before').content);
  expect(silhouette).not.toBe('none');

  await scrollToEnd(page);
  await screenDrawn(page);
  const after = await stats(page);
  const end = (await onScreen(page)).parts;
  for (const part of end) expect(after.log).toContain(`15 ${part}`);
  // the tiles passed on the way were not all drawn
  expect(after.renders).toBeLessThan(COUNT / 2);
  expect(await page.locator('.part-tile[data-preview="waiting"]').count()).toBeGreaterThan(COUNT / 2);
});

test('a second visit draws nothing; a library update draws again', async ({ page }) => {
  const library = manyPartsLibrary(COUNT);
  await open(page, library, { config: { pictureWarmup: 'off' } });
  await openTechnic(page);
  expect((await stats(page)).renders).toBeGreaterThan(0);
  await page.evaluate(() => window.studbench.palette.previewer.flush());

  await page.reload();
  await expect.poll(() => page.evaluate(() => window.studbench.partIndex?.length ?? 0), LOAD).toBe(library.count);
  await openTechnic(page);
  const again = await stats(page);
  expect(again.renders).toBe(0);
  expect(again.hits).toBeGreaterThan(0);

  library.setTag('"many-2"'); // the library on the server was updated
  await page.reload();
  await expect.poll(() => page.evaluate(() => window.studbench.partIndex?.length ?? 0), LOAD).toBe(library.count);
  await openTechnic(page);
  expect((await stats(page)).renders).toBeGreaterThan(0);
});

test('another colour is tinted from the one render; a part with a fixed colour is drawn again', async ({ page }) => {
  const library = manyPartsLibrary(COUNT);
  await open(page, library, { config: { pictureWarmup: 'off' } });
  await openTechnic(page);
  const tile = page.locator('.part-tile[data-part="g0.dat"]');
  const red = await tile.locator('img').getAttribute('src');
  const before = await stats(page);
  expect(before.log).toContain('15 gfix.dat');
  await page.locator('#colour-swatches .swatch[data-colour="1"]').click(); // blue
  await expect.poll(() => tile.locator('img').getAttribute('src'), LOAD).not.toBe(red);
  await screenDrawn(page);
  const after = await stats(page);
  expect(after.tints).toBeGreaterThan(before.tints);
  expect(after.log.slice(before.log.length)).toEqual(['1 gfix.dat']); // only the part with a fixed colour
});

test('the warm-up draws the kids groups in the background; off draws nothing ahead', async ({ page }) => {
  const library = manyPartsLibrary(60);
  await open(page, library);
  await expect.poll(async () => (await stats(page)).warm, LOAD).toBeGreaterThan(5);
  await page.evaluate(() => window.studbench.palette.previewer.flush());
  // the group opens with the pictures already there
  await page.locator('.group-tile[data-group="technic"]').click();
  await screenDrawn(page);

  const off = manyPartsLibrary(60);
  off.setTag('"many-off"');
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await page.route('**/ldraw/**', off.handler);
  await page.route('**/config.json', (route) => route.fulfill({ json: { pictureWarmup: 'off' } }));
  await page.reload();
  await expect.poll(() => page.evaluate(() => window.studbench.partIndex?.length ?? 0), LOAD).toBe(off.count);
  await frames(page, 30);
  expect((await stats(page)).warm).toBe(0);
});

test.describe('over plain http on a LAN name', () => {
  test.use({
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
});
