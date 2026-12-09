import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, ready, action, LOAD } from './fixtures.js';
import { FIXTURE_LIBRARY } from '../helpers/zip.js';
import { parseOwnedParts } from '../../public/js/owned-parts.js';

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

const add = (page, list) => page.evaluate((items) => {
  for (const [part, colour, x] of items) window.studbench.editor.model.add({ part, colour, position: { x, y: -24, z: 0 } });
}, list);
const status = (page) => page.locator('#edit-status');
const exportButton = (page) => ({ click: () => action(page, 'Export parts list for Studstash') });

test('the parts list is exported as a CSV that reads back with the same counts', async ({ page }) => {
  await start(page);
  await add(page, [['3001.dat', 4, 0], ['3001.dat', 4, 40], ['3001.dat', 4, 80], ['3023.dat', 71, 200], ['3023.dat', 1, 240]]);
  await page.locator('#model-name').fill('Test house');
  const [download] = await Promise.all([page.waitForEvent('download'), exportButton(page).click()]);
  expect(download.suggestedFilename()).toBe('Test-house-parts.csv');
  const text = readFileSync(await download.path(), 'utf8');
  expect(text.split('\n')[0]).toBe('Part,Color,Quantity');
  const rows = parseOwnedParts(text).map((r) => `${r.part} ${r.color} ${r.quantity}`).sort();
  expect(rows).toEqual(['3001 4 3', '3023 1 1', '3023 71 1']);
  await expect(status(page)).toContainText('Saved Test-house-parts.csv: 5 pieces in 3 part and colour lines');
  await expect(page.locator('#file-report')).toBeHidden();
});

test('parts that cannot be mapped are listed in plain words', async ({ page }) => {
  await start(page);
  await add(page, [['3001.dat', 4, 0], ['3020.dat', 16, 100], ['3020.dat', 16, 200]]);
  const [download] = await Promise.all([page.waitForEvent('download'), exportButton(page).click()]);
  expect(readFileSync(await download.path(), 'utf8')).toBe('Part,Color,Quantity\n3001,4,1\n');
  const report = page.locator('#file-report');
  await expect(report).toBeVisible();
  await expect(report).toContainText('Left out of the parts list');
  await expect(report).toContainText('Part 3020: 2 pieces still use LDraw colour 16');
  await expect(status(page)).toContainText('Some parts were left out.');
});

test('an empty model, or one with nothing mappable, exports nothing and says so', async ({ page }) => {
  await start(page);
  await exportButton(page).click();
  await expect(status(page)).toContainText('nothing to export');
  await add(page, [['3020.dat', 16, 0]]);
  await exportButton(page).click();
  await expect(status(page)).toContainText('None of the parts could be written');
  await expect(page.locator('#file-report')).toContainText('colour 16');
});

test('a mapping table that cannot be loaded gives a message', async ({ page }) => {
  await start(page);
  await page.route('**/data/id-map.json', (route) => route.fulfill({ status: 500, body: 'no' }));
  await add(page, [['3001.dat', 4, 0]]);
  await exportButton(page).click();
  await expect(status(page)).toContainText('could not be loaded (500)');
});
