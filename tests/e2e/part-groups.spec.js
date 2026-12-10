// Kids mode's picture palette (#98): group tiles first, sub-groups for large groups, big part pictures,
// icon breadcrumbs, a magnifier for the search and colour swatches; no words on screen. Grown-ups get the
// same groups as a filter next to the search. By mouse and by touch on phones and tablets.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, ready, axe, LOAD } from './fixtures.js';
import { FIXTURE_LIBRARY } from '../helpers/zip.js';

const KIDS = JSON.stringify({ active: 'p1', list: [{ id: 'main', name: 'Family', kids: false }, { id: 'p1', name: 'Mia', kids: true }] });
// the fixture library's parts and the starter set, 30 more bricks (so Bricks has sub-groups), and parts
// kids mode leaves out by default: a sticker, a printed variant, a baseplate, a Duplo brick
const INDEX = [
  '3001.dat\tBrick  2 x  4\t\tPart', '3003.dat\tBrick  2 x  2\t\tPart', '3004.dat\tBrick  1 x  2\t\tPart', '3005.dat\tBrick  1 x  1\t\tPart',
  '3020.dat\tPlate  2 x  4\t\tPart', '3022.dat\tPlate  2 x  2\t\tPart', '3023.dat\tPlate  1 x  2\t\tPart', '3024.dat\tPlate  1 x  1\t\tPart',
  '3673.dat\tTechnic Pin\tTechnic\tPart', '3700.dat\tTechnic Brick  1 x  2 with Hole\tTechnic\tPart',
  '4624.dat\tWheel  8mm D. x  6mm\t\tPart', '60592.dat\tWindow  1 x  2 x  2 Flat Front\t\tPart', '3626c.dat\tMinifig Head\t\tPart',
  ...Array.from({ length: 12 }, (_, i) => `r${i}.dat\tBrick  1 x ${i + 1} Round\t\tPart`),
  ...Array.from({ length: 12 }, (_, i) => `l${i}.dat\tBrick  1 x ${i + 3} x  3\t\tPart`),
  ...Array.from({ length: 6 }, (_, i) => `s${i}.dat\tBrick  2 x  2 with Groove ${'abcdef'[i]}\t\tPart`),
  'st1.dat\tSticker  1 x  6 with Arrow\tSticker\tPart', '3001p11.dat\tBrick  2 x  4 with Pattern\t\tPart',
  '3811.dat\tBaseplate 32 x 32\t\tPart', '3437.dat\tDuplo Brick  2 x  2\t\tPart',
].join('\n');

async function start(page, { kids = true, config = null } = {}) {
  // these tests use every part kids mode offers (#98); the small catalogue (#156) is kids-catalogue.spec.js
  if (kids) await page.addInitScript((k) => { if (!localStorage.getItem('studbench.profiles')) { localStorage.setItem('studbench.profiles', k); localStorage.setItem('studbench.kidsCatalogue', JSON.stringify({ p1: { size: 'all' } })); } }, KIDS);
  if (config) await page.route('**/config.json', (route) => route.fulfill({ json: config }));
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
  await expect.poll(() => page.evaluate(() => window.studbench.partIndex?.length ?? 0), LOAD).toBeGreaterThan(0);
}

const groups = (page) => page.locator('.group-tile');
const parts = (page) => page.locator('.part-tile');
const group = (page, id) => page.locator(`.group-tile[data-group="${id}"]`);
const sub = (page, id) => page.locator(`.group-tile[data-subgroup="${id}"]`);
const allPartsInGrid = async (page) => {
  for (let i = 0; i < 10 && await page.locator('.part-more').count(); i += 1) {
    await page.locator('.palette-scroll').evaluate((el) => { el.scrollTop = el.scrollHeight; });
  }
  return page.locator('.part-tile').evaluateAll((tiles) => tiles.map((t) => t.dataset.part));
};

test('kids mode opens with picture groups; a group, a sub-group, the breadcrumbs and Favourites by click', async ({ page }) => {
  await start(page);
  await expect(page.locator('html')).toHaveAttribute('data-kids', 'true');
  await expect(groups(page)).toHaveCount(7); // only groups with parts: no tiles, slopes … in this library
  expect(await groups(page).evaluateAll((g) => g.map((b) => b.dataset.group))).toEqual(['favourites', 'bricks', 'plates', 'wheels', 'windows', 'figures', 'technic']);
  await expect(parts(page)).toHaveCount(0);
  await expect(group(page, 'bricks')).toHaveAttribute('aria-label', 'Bricks');
  await expect(group(page, 'bricks')).toHaveAttribute('data-preview', 'ready', LOAD); // the picture of a brick from the library
  await expect(group(page, 'figures')).toHaveAttribute('data-preview', 'missing', LOAD); // not in the library: the emoji stays
  await expect(group(page, 'figures').locator('.group-icon')).toHaveText('🙂');
  await expect(page.locator('#part-count')).toHaveText('');
  // no words on the tiles or the breadcrumbs: names only as accessible names and tooltips
  expect(await page.locator('#part-grid').evaluate((g) => g.innerText.replace(/\p{Extended_Pictographic}|️|\s/gu, ''))).toBe('');
  await expect(page.locator('#kids-home')).toBeDisabled();

  // Bricks is large: sub-groups first
  await group(page, 'bricks').click();
  expect(await groups(page).evaluateAll((g) => g.map((b) => b.dataset.subgroup))).toEqual(['round', '1xn', '2xn', 'special']);
  await expect(page.locator('#kids-group')).toBeHidden();
  await sub(page, 'round').click();
  await expect(parts(page)).toHaveCount(12);
  await expect(page.locator('#kids-group')).toBeVisible();
  await expect(page.locator('#kids-group')).toHaveAttribute('aria-label', 'Bricks');
  await page.locator('#kids-group').click();
  await expect(sub(page, '2xn')).toBeVisible();
  await sub(page, '2xn').click();
  // the common parts first; printed variants and Duplo are left out
  const twoByN = await allPartsInGrid(page);
  expect(twoByN.slice(0, 2)).toEqual(['3003.dat', '3001.dat']);
  expect(twoByN).not.toContain('3001p11.dat');
  expect(twoByN).not.toContain('3437.dat');
  await expect(parts(page).first().locator('.part-name')).toHaveCSS('position', 'absolute'); // the name is for screen readers only
  await page.locator('#kids-home').click();
  await expect(groups(page)).toHaveCount(7);

  // Favourites: the starter set; a part is picked by a click and placed as before
  await group(page, 'favourites').click();
  await expect(parts(page)).toHaveCount(8);
  await expect(page.locator('#part-count')).toHaveText('8 parts');
  await page.locator('.part-tile[data-part="3001.dat"]').click();
  await expect.poll(() => page.evaluate(() => window.studbench.editor.state.mode), LOAD).toBe('placing');
  // a group without sub-groups shows its parts at once
  await page.locator('#kids-home').click();
  await group(page, 'technic').click();
  await expect(parts(page)).toHaveCount(2);
  await expect(page.locator('.part-tile[data-part="st1.dat"], .part-tile[data-part="3811.dat"]')).toHaveCount(0);
  for (const theme of ['light', 'dark']) {
    await page.locator('.menu summary').click();
    await page.locator('#theme').selectOption(theme);
    await page.locator('.menu summary').click();
    await axe(page);
  }
});

test('kids mode: the magnifier opens the search, the swatches choose the colour', async ({ page }) => {
  await start(page);
  await expect(page.getByLabel('Search')).toBeHidden();
  await expect(page.locator('#colour-select')).toBeHidden();
  const swatches = page.locator('#colour-swatches .swatch');
  await expect(swatches).toHaveCount(6);
  await expect(swatches.first()).toHaveAttribute('aria-label', 'Red');
  await expect(page.locator('#colour-swatches .swatch[data-colour="4"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#colour-swatches .swatch[data-colour="1"]').click();
  await expect(page.locator('#colour-select')).toHaveValue('1');
  await expect(page.locator('#colour-swatches .swatch[data-colour="1"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#colour-swatches .swatch[data-colour="4"]')).toHaveAttribute('aria-pressed', 'false');
  await expect(group(page, 'bricks')).toHaveAttribute('data-preview', 'ready', LOAD); // drawn again in blue

  await page.locator('#kids-find').click();
  await expect(page.locator('#kids-find')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#part-search')).toBeVisible();
  await expect(page.locator('#part-search')).toBeFocused();
  await expect(groups(page)).toHaveCount(7); // nothing typed yet: still the groups
  await page.locator('#part-search').fill('brick 2x4');
  await expect(parts(page)).toHaveCount(1); // the printed variant is left out
  await page.locator('#part-search').press('Enter');
  await expect.poll(() => page.evaluate(() => window.studbench.editor.state.mode), LOAD).toBe('placing');
  await page.locator('#kids-find').click();
  await expect(page.locator('#part-search')).toBeHidden();
  await expect(page.locator('#part-search')).toHaveValue('');
  await expect(groups(page)).toHaveCount(7);
  await page.locator('#kids-find').click();
  await page.locator('#part-search').fill('pin');
  await page.locator('#kids-home').click(); // home closes the search too
  await expect(page.locator('#part-search')).toBeHidden();
  await axe(page);
});

test('with kidsAllParts the kids palette offers every part, stickers and baseplates too', async ({ page }) => {
  await start(page, { config: { kidsAllParts: true } });
  await group(page, 'more').click();
  expect(await allPartsInGrid(page)).toContain('st1.dat');
  await page.locator('#kids-home').click();
  await group(page, 'plates').click();
  expect(await allPartsInGrid(page)).toContain('3811.dat');
});

test('grown-ups: the picture groups as a filter next to the search; leaving kids mode shows all parts again', async ({ page }) => {
  await start(page, { kids: false });
  const groupOptions = await page.locator('#part-category optgroup[data-kind="groups"] option').allTextContents();
  expect(groupOptions).toContain('🚗 Wheels and vehicles');
  expect(groupOptions.join()).not.toContain('Favourites');
  await page.getByLabel('Category').selectOption('group:wheels');
  await expect(parts(page)).toHaveCount(1);
  await expect(parts(page).first()).toHaveAttribute('data-part', '4624.dat');
  await page.getByLabel('Category').selectOption('group:bricks');
  await page.getByLabel('Search').fill('round 1x2');
  await expect(parts(page)).toHaveCount(1);
  await expect(page.locator('#kids-crumbs')).toBeHidden();
  await expect(page.locator('#colour-swatches')).toBeHidden();
  // kids mode on: the groups; off again: the full list
  await page.locator('.menu summary').click();
  await page.getByLabel('Kids mode').check();
  await page.locator('.menu summary').click();
  await expect(groups(page)).toHaveCount(7);
  await page.locator('.menu summary').click();
  await page.getByLabel('Kids mode').uncheck();
  await page.locator('.menu summary').click();
  await expect(groups(page)).toHaveCount(0);
  await expect(page.locator('#part-count')).toHaveText(/\d+ parts/);
});

for (const [name, viewport] of [['phone', { width: 390, height: 844 }], ['tablet', { width: 820, height: 1180 }], ['tablet in landscape', { width: 1180, height: 820 }]]) {
  test.describe(`kids palette by touch on a ${name}`, () => {
    test.use({ viewport, hasTouch: true, isMobile: viewport.width < 800 });

    test('groups, breadcrumbs, swatches and parts work with taps; every target is 56 px or more', async ({ page }) => {
      await start(page);
      for (const target of await page.locator('.group-tile, #kids-crumbs button:visible, #colour-swatches .swatch').all()) {
        const box = await target.boundingBox();
        expect(box.width).toBeGreaterThanOrEqual(56);
        expect(box.height).toBeGreaterThanOrEqual(56);
      }
      await page.locator('#colour-swatches .swatch[data-colour="14"]').tap();
      await expect(page.locator('#colour-select')).toHaveValue('14');
      await group(page, 'bricks').tap();
      await sub(page, '2xn').tap();
      const tile = page.locator('.part-tile[data-part="3001.dat"]'); // a part the fixture library has
      const box = await tile.boundingBox();
      expect(box.width).toBeGreaterThanOrEqual(56);
      expect(box.height).toBeGreaterThanOrEqual(56);
      await tile.tap();
      await expect.poll(() => page.evaluate(() => window.studbench.editor.state.mode), LOAD).toBe('placing');
      await page.locator('#kids-group').tap();
      await expect(sub(page, 'round')).toBeVisible();
      await page.locator('#kids-home').tap();
      await expect(groups(page)).toHaveCount(7);
      await page.locator('#kids-find').tap();
      await expect(page.locator('#part-search')).toBeVisible();
      await axe(page);
    });
  });
}
