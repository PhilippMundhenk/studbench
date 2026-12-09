// The palette lists the loaded library's parts from its index (#90): search, categories, cards drawn a page
// at a time while scrolling, by mouse and by touch.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, ready, axe, LOAD } from './fixtures.js';
import { FIXTURE_LIBRARY } from '../helpers/zip.js';

// the fixture library's six parts plus 144 parts that only the index knows (no pictures for those)
const INDEX = [
  '3001.dat\tBrick  2 x  4\t\tPart UPDATE 2004-03', '3003.dat\tBrick  2 x  2\t\tPart', '3020.dat\tPlate  2 x  4\t\tPart',
  '3023.dat\tPlate  1 x  2\t\tPart', '3673.dat\tTechnic Pin\tTechnic\tPart', '3700.dat\tTechnic Brick  1 x  2 with Hole\tTechnic\tPart',
  '3002a.dat\t=Brick  2 x  3 alias\t\tPart Alias', '9999.dat\t~Moved to 3001\t\tPart',
  ...Array.from({ length: 144 }, (_, i) => `t${i}.dat\tTile  1 x ${i + 1}\t\tPart`),
].join('\n');

async function start(page, { index = true } = {}) {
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
  await expect(page.locator('html')).toHaveAttribute('data-library', 'server', LOAD);
}

const tiles = (page) => page.locator('.part-tile');
const count = (page) => page.locator('#part-count');

test('the palette lists every part of the library, searches and filters it, and draws more cards while scrolling', async ({ page }) => {
  await start(page);
  await expect(count(page)).toHaveText('150 parts'); // aliases and moved parts are left out
  await expect(page.locator('#part-source')).toBeHidden();
  await expect(tiles(page)).toHaveCount(60); // the first page
  await expect(page.locator('#part-category option').first()).toHaveText('All categories');
  const categories = await page.locator('#part-category optgroup[data-kind="ldraw"] option').allTextContents();
  expect(categories).toEqual(['Brick', 'Plate', 'Technic', 'Tile']);

  // scrolling to the end of the list draws the next pages
  await page.locator('.palette-scroll').evaluate((el) => { el.scrollTop = el.scrollHeight; });
  await expect(tiles(page)).toHaveCount(120);
  await page.locator('.palette-scroll').evaluate((el) => { el.scrollTop = el.scrollHeight; });
  await expect(tiles(page)).toHaveCount(150);
  await expect(page.locator('.part-more')).toHaveCount(0);

  await page.getByLabel('Search').fill('technic pin');
  await expect(tiles(page)).toHaveCount(1);
  await expect(tiles(page).first()).toContainText('Technic Pin');
  await page.getByLabel('Search').fill('');
  await page.getByLabel('Category').selectOption('Plate');
  await expect(count(page)).toHaveText('2 parts');
  await expect(tiles(page).first()).toContainText('Plate 1 x 2');
  await axe(page);

  // a part only the library knows is named from its index elsewhere too
  expect(await page.evaluate(() => window.studbench.partIndex.length)).toBe(150);
  await tiles(page).first().click();
  await expect.poll(() => page.evaluate(() => window.studbench.editor.state.mode), LOAD).toBe('placing');
  await expect(page.locator('#edit-status')).toContainText('Placing Plate 1 x 2');

  // opened again, the list comes from the copy kept in the browser
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-library', 'server', LOAD);
  await expect(count(page)).toHaveText('150 parts');
});

test('without an index on the server the built-in parts are shown and the palette says why', async ({ page }) => {
  await start(page, { index: false });
  await expect(page.locator('#part-source')).toHaveText(/^\d\d common parts until the server lists its library/);
  await expect(count(page)).toHaveText(/^\d\d parts$/);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('the full list scrolls and a part is picked with a tap', async ({ page }) => {
    await start(page);
    await expect(count(page)).toHaveText('150 parts');
    const box = await tiles(page).first().boundingBox();
    expect(box.height).toBeGreaterThanOrEqual(48);
    expect(box.width).toBeGreaterThanOrEqual(48);
    await page.locator('.palette-scroll').evaluate((el) => { el.scrollTop = el.scrollHeight; });
    await expect(tiles(page)).toHaveCount(120);
    await page.locator('#palette-handle').tap(); // the search shows from the sheet's half height up (#137)
    await page.getByLabel('Search').fill('technic pin');
    await tiles(page).first().tap();
    await expect.poll(() => page.evaluate(() => window.studbench.editor.state.mode), LOAD).toBe('placing');
    await expect(page.locator('#edit-status')).toContainText('Placing Technic Pin');
  });
});
