// Part search and part names in six languages (#98): the palette shows the localised short name with the
// English name below, and a search in the interface language finds the English-named parts.
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test, expect, ready, axe, LOAD } from './fixtures.js';
import { FIXTURE_LIBRARY } from '../helpers/zip.js';

const words = (lang) => JSON.parse(readFileSync(resolve(import.meta.dirname, `../../public/i18n/parts/${lang}.json`), 'utf8'));
const text = (entry) => (typeof entry === 'string' ? entry : entry.t);
const INDEX = ['3001.dat\tBrick  2 x  4\t\tPart', '3020.dat\tPlate  2 x  4\t\tPart', '3023.dat\tPlate  1 x  2\t\tPart',
  '3062b.dat\tBrick  1 x  1 Round with Hollow Stud\t\tPart', '3673.dat\tTechnic Pin\tTechnic\tPart', '9999.dat\tMinifig Torso Hoodie\tMinifig\tPart'].join('\n');

async function start(page, lang, { index = true } = {}) {
  await page.addInitScript((l) => localStorage.setItem('studbench.language', JSON.stringify({ main: l })), lang);
  await page.route('**/ldraw/**', (route) => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname.replace(/^\/ldraw\//, ''));
    if (path === 'studbench-parts.tsv' && index) return route.fulfill({ status: 200, contentType: 'text/tab-separated-values', body: INDEX });
    try {
      return route.fulfill({ status: 200, contentType: 'text/plain', body: readFileSync(join(FIXTURE_LIBRARY, path)) });
    } catch {
      return route.fulfill({ status: 404, body: 'Not found' });
    }
  });
  await ready(page);
  await expect(page.locator('html')).toHaveAttribute('lang', lang);
  await expect(page.locator('html')).toHaveAttribute('data-library', 'server', LOAD);
}

const tile = (page, part) => page.locator(`.part-tile[data-part="${part}"]`);

test('German: names in German with the English name below, colours in German, search with German words', async ({ page }) => {
  await start(page, 'de');
  await expect(page.locator('.part-tile')).toHaveCount(6);
  await expect(tile(page, '3001.dat').locator('.part-name')).toHaveText('Stein 2 x 4');
  await expect(tile(page, '3001.dat').locator('.part-en')).toHaveText('Brick 2 x 4');
  await expect(tile(page, '3001.dat')).toHaveAttribute('title', 'Englischer Name: Brick 2 x 4');
  await expect(tile(page, '3062b.dat').locator('.part-name')).toHaveText('Stein 1 x 1 rund mit hohl Noppe');
  // a word the table does not know stays English
  await expect(tile(page, '9999.dat').locator('.part-name')).toHaveText('Minifigur Torso Hoodie');
  await expect(page.locator('#colour-select option[value="4"]')).toHaveText('Rot');
  // the LDraw categories in German, the picture groups too
  await expect(page.locator('#part-category optgroup[data-kind="ldraw"] option[value="Brick"]')).toHaveText('Stein');
  await expect(page.locator('#part-category option[value="group:bricks"]')).toHaveText('🧱 Steine');

  const search = page.locator('#part-search');
  for (const [query, found] of [['Steine 2x4', ['3001.dat']], ['platte', ['3023.dat', '3020.dat']], ['Platten 2 x 4', ['3020.dat']],
    ['rund', ['3062b.dat']], ['brick 2x4', ['3001.dat']], ['Drache', []]]) {
    await search.fill(query);
    await expect.poll(() => page.locator('.part-tile').evaluateAll((t) => t.map((b) => b.dataset.part).sort()), query).toEqual([...found].sort());
  }
  await search.fill('Stein 2x4');
  await tile(page, '3001.dat').click();
  await expect.poll(() => page.evaluate(() => window.studbench.editor.state.mode), LOAD).toBe('placing');
  for (const theme of ['light', 'dark']) {
    await page.locator('.menu summary').click();
    await page.locator('#theme').selectOption(theme);
    await page.locator('.menu summary').click();
    await axe(page);
  }
});

// a word of the language's table for "brick" and for "plate", typed the way a user would
for (const lang of ['en', 'de', 'es', 'fr', 'hi', 'zh']) {
  test(`search in ${lang}: the word for brick finds the bricks, the word for plate the plates`, async ({ page }) => {
    await start(page, lang);
    const table = lang === 'en' ? null : words(lang).words;
    const brick = table ? text(table.brick) : 'brick';
    const plate = table ? text(table.plate) : 'plate';
    await page.locator('#part-search').fill(`${brick} 2x4`);
    await expect(page.locator('.part-tile')).toHaveCount(1);
    await expect(page.locator('.part-tile')).toHaveAttribute('data-part', '3001.dat');
    await page.locator('#part-search').fill(lang === 'zh' ? `${plate}1x2` : `${plate} 1x2`); // Chinese without spaces
    await expect(page.locator('.part-tile')).toHaveCount(1);
    await expect(page.locator('.part-tile')).toHaveAttribute('data-part', '3023.dat');
    const name = await tile(page, '3023.dat').locator('.part-name').textContent();
    if (lang === 'en') {
      expect(name).toBe('Plate 1 x 2');
      await expect(tile(page, '3023.dat').locator('.part-en')).toBeHidden();
    } else {
      expect(name.toLowerCase()).toContain(plate.toLowerCase());
      await expect(tile(page, '3023.dat').locator('.part-en')).toHaveText('Plate 1 x 2');
    }
  });
}

test('without its word table (missing on the server) the names stay English and the search still works', async ({ page }) => {
  await page.route('**/i18n/parts/fr.json', (route) => route.fulfill({ status: 404, body: 'Not found' }));
  await start(page, 'fr');
  await expect(tile(page, '3001.dat').locator('.part-name')).toHaveText('Brick 2 x 4');
  await page.locator('#part-search').fill('brick 2x4');
  await expect(page.locator('.part-tile')).toHaveCount(1);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('a part found with a Chinese word is placed with a tap', async ({ page }) => {
    await start(page, 'zh');
    await page.locator('#palette-handle').tap(); // the search shows from the sheet's half height up (#137)
    await page.locator('#part-search').fill('砖块2x4');
    await expect(page.locator('.part-tile')).toHaveCount(1);
    await expect(tile(page, '3001.dat').locator('.part-name')).toHaveText('砖块 2 x 4');
    await tile(page, '3001.dat').tap();
    await expect.poll(() => page.evaluate(() => window.studbench.editor.state.mode), LOAD).toBe('placing');
    await axe(page);
  });
});
