// Kids mode's catalogue (#156): the small hand-picked set by default, sub-groups of at most 24 tiles
// (Technic is split), "more" for the rest of a long sub-group and to widen a search, the size per profile
// behind the grown-up PIN, and "only what we have" from the Studstash export. No words, axe clean.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, ready, axe, LOAD } from './fixtures.js';
import { noWords } from './guard.js';
import { FIXTURE_LIBRARY } from '../helpers/zip.js';

const PIN = '4711';
const LIST = JSON.parse(readFileSync(new URL('../../public/data/kids-parts.json', import.meta.url), 'utf8'));
const KIDS = JSON.stringify({ active: 'p1', list: [{ id: 'main', name: 'Family', kids: false }, { id: 'p1', name: 'Mia', kids: true }] });
// names the way the library gives them, so the parts land in their groups and sub-groups
const NAMES = {
  bricks: ['Brick 1 x 3', 'Brick 2 x 3', 'Brick 2 x 2 Round'], plates: ['Plate 1 x 3', 'Plate 2 x 3', 'Plate 2 x 2 Round'],
  tiles: ['Tile 2 x 2'], slopes: ['Slope Brick 45 2 x 2'], round: ['Cone 1 x 1'], wheels: ['Wheel Rim 8 x 11'], windows: ['Window 1 x 2 x 2'],
  figures: ['Minifig Hair', 'Minifig Head', 'Minifig Legs', 'Minifig Torso', 'Minifig Cup'], nature: ['Plant Flower'], shapes: ['Arch 1 x 4'],
};
const TECHNIC = ['Technic Beam 5', 'Technic Pin with Friction', 'Technic Gear 8 Tooth', 'Technic Cross Block 1 x 2', 'Technic Panel Fairing #1', 'Technic Axle 4', 'Technic Beam 7', 'Technic Beam 3 x 0.5 Liftarm'];
const MORE_BEAMS = 40; // beams outside the small set: medium and all have more
const SMALL_BEAMS = LIST.groups.technic.parts.filter((_, i) => /Beam/.test(TECHNIC[i % TECHNIC.length])).length;
const INDEX = [
  ...Object.entries(LIST.groups).flatMap(([id, g]) => g.parts.map((part, i) => (id === 'technic' ? `${part}\t${TECHNIC[i % TECHNIC.length]}\tTechnic\tPart` : `${part}\t${NAMES[id][i % NAMES[id].length]}\t\tPart`))),
  ...Array.from({ length: MORE_BEAMS }, (_, i) => `xb${i}.dat\tTechnic Beam ${i + 20}\tTechnic\tPart`),
  'xbush.dat\tTechnic Bush 1/2 Smooth\tTechnic\tPart', // tiny: never in small or medium
].join('\n');

async function start(page, { size = null, owned = false, pin = false } = {}) {
  await page.addInitScript(([k, s]) => {
    if (localStorage.getItem('studbench.profiles')) return;
    localStorage.setItem('studbench.profiles', k);
    if (s) localStorage.setItem('studbench.kidsCatalogue', JSON.stringify({ p1: s }));
  }, [KIDS, size ? { size, owned } : null]);
  if (owned) {
    // the parts list Studstash exports (#39), imported earlier: one beam and one pin of the small set
    const csv = `Part,Color,Quantity\n${LIST.groups.technic.parts[0].replace('.dat', '')},71,2\n${LIST.groups.technic.parts[1].replace('.dat', '')},0,4\n`;
    await page.addInitScript((text) => { if (!localStorage.getItem('studbench.owned')) localStorage.setItem('studbench.owned', JSON.stringify({ name: 'house.csv', text })); }, csv);
  }
  await page.route('**/config.json', (route) => route.fulfill({ json: { kids: { pin: pin ? 'set' : '' } } }));
  await page.route('**/api/kids-pin', (route) => {
    const sent = JSON.parse(route.request().postData()).pin;
    return route.fulfill({ status: sent === PIN ? 200 : 403, json: sent === PIN ? { ok: true } : { error: 'pin' } });
  });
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
  await expect(page.locator('html')).toHaveAttribute('data-kids', 'true');
  await page.evaluate(() => window.studbench.palette.kidsReady); // the small set is read
}

const group = (page, id) => page.locator(`.group-tile[data-group="${id}"]`);
const sub = (page, id) => page.locator(`.group-tile[data-subgroup="${id}"]`);
const parts = (page) => page.locator('.part-tile');
const more = (page) => page.locator('.more-tile');
/** Scrolls the list until every page of tiles is there (60 at a time, #90). */
async function allPages(page) {
  await expect.poll(() => page.evaluate(() => {
    document.querySelector('.palette-scroll').scrollTop = 1e9;
    return !document.querySelector('.part-more');
  }), LOAD).toBe(true);
}
const subgroups = (page) => page.locator('.group-tile[data-subgroup]').evaluateAll((tiles) => tiles.map((t) => t.dataset.subgroup));

test('the small catalogue: Technic is split into sub-groups of at most 24 tiles; no words, axe clean', async ({ page }) => {
  await start(page);
  await group(page, 'technic').click();
  expect(await subgroups(page)).toEqual(['gears', 'panels', 'connectors', 'pins', 'beams']);
  await noWords(page, 'Technic sub-groups');
  for (const id of ['gears', 'panels', 'connectors', 'pins', 'beams']) {
    await sub(page, id).click();
    const n = await parts(page).count();
    expect(n, id).toBeGreaterThan(0);
    expect(n, id).toBeLessThanOrEqual(24);
    await expect(more(page)).toHaveCount(0); // nothing more in the small set
    await page.locator('#kids-group').click();
  }
  await sub(page, 'beams').click();
  expect(await parts(page).evaluateAll((t) => t.map((x) => x.dataset.part))).not.toContain('xb0.dat'); // not hand-picked
  await noWords(page, 'Technic beams');
  await axe(page);
  // every other group: its tiles or sub-groups hold at most 24
  for (const id of Object.keys(NAMES)) {
    await page.locator('#kids-home').click();
    if (!(await group(page, id).count())) continue;
    await group(page, id).click();
    const subs = await subgroups(page);
    if (!subs.length) { expect(await parts(page).count(), id).toBeLessThanOrEqual(24); continue; }
    for (const s of subs) {
      await sub(page, s).click();
      expect(await parts(page).count(), `${id}/${s}`).toBeLessThanOrEqual(24);
      await page.locator('#kids-group').click();
    }
  }
});

test('all parts: a long sub-group shows 24 and "more" shows the rest; a search widens with "more"', async ({ page }) => {
  await start(page, { size: 'all' });
  await group(page, 'technic').click();
  await sub(page, 'beams').click();
  await expect(parts(page)).toHaveCount(24);
  await expect(more(page)).toHaveAttribute('data-more', 'all');
  await expect(more(page)).toHaveAttribute('aria-label', 'More');
  await noWords(page, 'beams with more');
  await more(page).click();
  await allPages(page);
  await expect(parts(page)).toHaveCount(SMALL_BEAMS + MORE_BEAMS);
  await expect(more(page)).toHaveCount(0);
  // back home: the sub-group is short again
  await page.locator('#kids-home').click();
  await group(page, 'technic').click();
  await sub(page, 'beams').click();
  await expect(parts(page)).toHaveCount(24);
});

test('a search looks in the small set; "more" widens it to medium, then to all', async ({ page }) => {
  await start(page);
  await page.locator('#kids-find').click();
  await page.locator('#part-search').fill('beam');
  await expect(parts(page)).toHaveCount(SMALL_BEAMS); // the small set's beams
  await expect(more(page)).toHaveAttribute('data-more', 'wider');
  await more(page).click(); // medium: the beams with the shortest names join
  await expect.poll(() => parts(page).count()).toBeGreaterThan(SMALL_BEAMS);
  await allPages(page);
  await expect(more(page)).toHaveAttribute('data-more', 'wider');
  await more(page).click(); // all
  await allPages(page);
  await expect(parts(page)).toHaveCount(SMALL_BEAMS + MORE_BEAMS);
  await expect(more(page)).toHaveCount(0);
  expect(await parts(page).evaluateAll((t) => t.map((x) => x.dataset.part))).not.toContain('xbush.dat');
});

test('the size is a setting of the profile and needs the grown-up PIN', async ({ page }) => {
  await start(page, { pin: true });
  await page.locator('.menu summary').click();
  await expect(page.locator('#kids-catalogue')).toHaveValue('small');
  await page.locator('#kids-catalogue').selectOption('all');
  await expect(page.locator('#pin-panel')).toBeVisible();
  await page.locator('#pin-cancel').click();
  await expect(page.locator('#kids-catalogue')).toHaveValue('small');
  await expect(page.locator('#profile-status')).toHaveText('The parts stay as they were.');
  await page.locator('#kids-catalogue').selectOption('all');
  await page.locator('#pin-input').fill(PIN);
  await page.locator('#pin-ok').click();
  await expect(page.locator('#profile-status')).toHaveText('The parts for this child are changed.');
  await page.locator('.menu summary').click();
  await group(page, 'technic').click();
  await sub(page, 'beams').click();
  await expect(more(page)).toHaveAttribute('data-more', 'all'); // every beam now, more than 24
  // kept for this profile
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-kids', 'true', LOAD);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('studbench.kidsCatalogue')).p1)).toEqual({ size: 'all', owned: false });
});

test('only what we have: the kids see the parts of the Studstash export', async ({ page }) => {
  await start(page, { size: 'small', owned: true });
  await group(page, 'technic').click();
  // two owned parts: no sub-groups, just them
  await expect(parts(page)).toHaveCount(2, LOAD);
  expect(await parts(page).evaluateAll((t) => t.map((x) => x.dataset.part).sort())).toEqual([LIST.groups.technic.parts[0], LIST.groups.technic.parts[1]].sort());
  await page.locator('#kids-home').click();
  await expect(page.locator('.group-tile[data-group]')).toHaveCount(1); // only Technic has owned parts
  // the setting shows because the family's parts are known; switching it off brings the small set back
  await page.locator('.menu summary').click();
  await expect(page.locator('#kids-owned')).toBeChecked();
  await page.locator('#kids-owned').uncheck();
  await page.locator('.menu summary').click();
  await group(page, 'technic').click();
  await expect(sub(page, 'beams')).toBeVisible();
});
