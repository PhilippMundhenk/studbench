// Search finds the common part first (#216): with a library's index shaped like the full one (alphabetical,
// "Animal Ant" first, many parts whose names begin alike), the review's queries (#202, M7) put the named part
// at the top, an empty search starts with the common parts, and the same works in another language and by
// touch on a phone.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, ready, LOAD } from './fixtures.js';
import { FIXTURE_LIBRARY } from '../helpers/zip.js';

const INDEX = [
  '23714.dat\tAnimal Ant\tAnimal\tPart', '6176.dat\tAnimal Bunny\tAnimal\tPart',
  ...Array.from({ length: 70 }, (_, i) => `82${String(i).padStart(2, '0')}.dat\tPlate  2 x  4 with Pattern ${i}\t\tPart`),
  '3001.dat\tBrick  2 x  4\t\tPart', '3001b.dat\tBrick  2 x  4 with Hole in Top\t\tPart', '3037.dat\tSlope Brick 45  2 x  4\tSlope\tPart',
  '2877.dat\tBrick  1 x  2 with Grille\t\tPart', '3004.dat\tBrick  1 x  2\t\tPart', '3020.dat\tPlate  2 x  4\t\tPart',
  '73200b-f1.dat\tMinifig Hips and Legs (Standing)\tMinifig\tPart',
].join('\n');

async function start(page, lang = 'en') {
  await page.addInitScript((l) => localStorage.setItem('studbench.language', JSON.stringify({ main: l })), lang);
  await page.route('**/ldraw/**', (route) => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname.replace(/^\/ldraw\//, ''));
    if (path === 'studbench-parts.tsv') return route.fulfill({ status: 200, contentType: 'text/tab-separated-values', body: INDEX });
    try {
      return route.fulfill({ status: 200, contentType: 'text/plain', body: readFileSync(join(FIXTURE_LIBRARY, path)) });
    } catch {
      return route.fulfill({ status: 404, body: 'Not found' });
    }
  });
  await ready(page);
  await expect(page.locator('html')).toHaveAttribute('data-library', 'server', LOAD);
  await expect(page.locator('#part-count')).toHaveText(/^79 /); // "79 parts", "79 Teile"
}

const first = (page) => page.locator('.part-tile').first();

test('the review\'s queries put the named part first; an empty search starts with the common parts', async ({ page }) => {
  await start(page);
  // not "Animal Ant": the kids' catalogue's bricks come first
  await expect(first(page)).toHaveAttribute('data-part', '3004.dat');
  for (const [query, part] of [['plate 2 x 4', '3020.dat'], ['plate 2x4', '3020.dat'], ['3020', '3020.dat'], ['brick 2 x 4', '3001.dat'],
    ['brick 1 x 2', '3004.dat'], ['hips and legs standing', '73200b-f1.dat']]) {
    await page.getByLabel('Search').fill(query);
    await expect(first(page), query).toHaveAttribute('data-part', part);
  }
  // every match is still listed: the 70 printed plates follow the plain one
  await page.getByLabel('Search').fill('plate 2 x 4');
  await expect(page.locator('#part-count')).toHaveText('71 parts');
});

test('in German "Platte 2 x 4" finds Plate 2 x 4 first', async ({ page }) => {
  await start(page, 'de');
  await page.getByLabel('Suche').fill('Platte 2 x 4');
  await expect(first(page)).toHaveAttribute('data-part', '3020.dat');
  await page.getByLabel('Suche').fill('Stein 1x2');
  await expect(first(page)).toHaveAttribute('data-part', '3004.dat');
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('the first card after a search is the part to place, picked with a tap', async ({ page }) => {
    await start(page);
    await page.locator('#palette-handle').tap(); // the search shows from the sheet's half height up (#137)
    await page.getByLabel('Search').fill('plate 2 x 4');
    await expect(first(page)).toHaveAttribute('data-part', '3020.dat');
    await first(page).tap();
    await expect.poll(() => page.evaluate(() => window.studbench.editor.state.spec?.part), LOAD).toBe('3020.dat');
  });
});
