import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, ready, axe, LOAD } from './fixtures.js';
import { FIXTURE_LIBRARY } from '../helpers/zip.js';

async function start(page) {
  await page.route('**/ldraw/**', (route) => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname.replace(/^\/ldraw\//, ''));
    try {
      return route.fulfill({ status: 200, contentType: 'text/plain', body: readFileSync(join(FIXTURE_LIBRARY, path)) });
    } catch {
      return route.fulfill({ status: 404, body: 'Not found' });
    }
  });
  await ready(page);
  await expect(page.locator('html')).toHaveAttribute('data-library', 'server', LOAD);
}

const tiles = (page) => page.locator('.part-tile');

test('search finds parts by words in any order, by number, and says when nothing matches', async ({ page }) => {
  await start(page);
  await expect(page.locator('#part-count')).toHaveText('27 parts');
  await page.getByLabel('Search').fill('4 x 2 brick');
  await expect(tiles(page)).toHaveCount(1);
  await expect(tiles(page).first()).toContainText('Brick 2 x 4');
  await expect(tiles(page).first()).toContainText('3001');
  await page.getByLabel('Search').fill('3023');
  await expect(tiles(page)).toHaveCount(1);
  await expect(page.locator('#part-count')).toHaveText('1 part');
  await page.getByLabel('Search').fill('dragon');
  await expect(tiles(page)).toHaveCount(0);
  await expect(page.locator('#part-empty')).toBeVisible();
  await page.getByLabel('Search').fill('');
  await expect(page.locator('#part-empty')).toBeHidden();
});

test('the category filter narrows the list', async ({ page }) => {
  await start(page);
  await page.getByLabel('Category').selectOption('Plates');
  await expect(tiles(page)).toHaveCount(11);
  await expect(page.locator('.part-tile[data-part="3001.dat"]')).toHaveCount(0);
  await page.getByLabel('Search').fill('brick');
  await expect(tiles(page)).toHaveCount(0);
});

test('the tiles show pictures rendered from the library, in the chosen colour, and are large', async ({ page }) => {
  await start(page);
  const picture = page.locator('.part-tile[data-part="3001.dat"] img');
  await expect(picture).toBeVisible();
  const red = await picture.getAttribute('src');
  expect(red).toMatch(/^data:image\/png/);
  await page.getByLabel('Colour').selectOption({ label: 'Blue' });
  await expect.poll(() => picture.getAttribute('src')).not.toBe(red);
  // parts missing from the fixture library have no picture, but still a name and number
  await expect(page.locator('.part-tile[data-part="3005.dat"] img')).toBeHidden();
  const box = await page.locator('.part-tile[data-part="3001.dat"]').boundingBox();
  expect(box.width).toBeGreaterThanOrEqual(44);
  expect(box.height).toBeGreaterThanOrEqual(44);
});

test('a card shows a placeholder while its picture is drawn and every card ends with a picture or none', async ({ page }) => {
  await start(page);
  await expect(page.locator('.part-tile[data-preview="drawing"]')).toHaveCount(0);
  await expect(page.locator('.part-tile[data-preview="ready"] .part-pic img:not([hidden])').first()).toBeVisible();
  await expect(page.locator('.part-tile[data-part="3005.dat"]')).toHaveAttribute('data-preview', 'missing', LOAD);
  await page.getByLabel('Colour').selectOption({ label: 'Blue' });
  await expect(page.locator('.part-tile[data-preview="drawing"]')).toHaveCount(0);
  const swatch = await page.locator('.part-tile[data-part="3005.dat"] .part-pic').boundingBox();
  expect(swatch.width).toBeGreaterThan(40); // the placeholder keeps the card's size
});

test('picking a part starts placing it in the chosen colour; Enter in the search picks the first match', async ({ page }) => {
  await start(page);
  await page.getByLabel('Colour').selectOption({ label: 'Green' });
  await page.locator('.part-tile[data-part="3023.dat"]').click();
  await expect.poll(() => page.evaluate(() => {
    const { state } = window.studbench.editor;
    return state.mode === 'placing' && state.ghost ? `${state.spec.part} ${state.spec.colour}` : '';
  }), LOAD).toBe('3023.dat 2');
  await expect(page.locator('.part-tile[data-part="3023.dat"]')).toHaveAttribute('aria-pressed', 'true');
  // a colour change while placing applies to the part in hand
  await page.getByLabel('Colour').selectOption({ label: 'Red' });
  await expect.poll(() => page.evaluate(() => window.studbench.editor.state.spec.colour)).toBe(4);
  await page.getByLabel('Search').fill('3020');
  await page.keyboard.press('Enter');
  await expect.poll(() => page.evaluate(() => window.studbench.editor.state.spec?.part)).toBe('3020.dat');
  // the last used parts come first
  await page.getByLabel('Search').fill('');
  await expect(tiles(page).first()).toHaveAttribute('data-part', '3020.dat');
});

test('the palette is axe clean in light and dark', async ({ page }) => {
  await start(page);
  await page.locator('.menu summary').click();
  for (const theme of ['light', 'dark']) {
    await page.locator('#theme').selectOption(theme);
    await axe(page);
  }
});

test('a damaged list of last used parts is ignored', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('studbench.recent', '{oops'));
  await start(page);
  await expect(tiles(page)).toHaveCount(27);
});
