// The palette says why part pictures are missing (#91): no parts library yet, or a picture that cannot be drawn.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, ready, axe, LOAD } from './fixtures.js';
import { FIXTURE_LIBRARY } from '../helpers/zip.js';

test('without a parts library the palette says pictures need it, and its button opens the library panel', async ({ page }) => {
  await ready(page);
  await expect(page.locator('html')).toHaveAttribute('data-library', 'none', LOAD);
  const note = page.locator('#part-pictures');
  await expect(note).toBeVisible();
  await expect(note).toContainText('Part pictures and the full list of parts need the LDraw parts library');
  await expect(page.locator('.part-tile').first()).toHaveAttribute('data-preview', 'none');
  await page.getByRole('button', { name: 'Load the parts library…' }).click();
  await expect(page.locator('#library-panel')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Download to the server' })).toBeFocused();
  await axe(page);
});

test('a picture that cannot be drawn is marked on its card and the reason is said in words', async ({ page }) => {
  const index = ['3001.dat\tBrick  2 x  4\t\tPart', '3020.dat\tPlate  2 x  4\t\tPart', 'x1.dat\tBrick  1 x  9\t\tPart'].join('\n');
  await page.route('**/ldraw/**', (route) => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname.replace(/^\/ldraw\//, ''));
    if (path === 'studbench-parts.tsv') return route.fulfill({ status: 200, contentType: 'text/plain', body: index });
    try {
      return route.fulfill({ status: 200, contentType: 'text/plain', body: readFileSync(join(FIXTURE_LIBRARY, path)) });
    } catch {
      return route.fulfill({ status: 404, body: 'Not found' });
    }
  });
  await ready(page);
  await expect(page.locator('html')).toHaveAttribute('data-library', 'server', LOAD);
  await expect(page.locator('#part-pictures')).toBeHidden();
  await expect(page.locator('#part-count')).toHaveText('3 parts');
  const missing = page.locator('.part-tile[data-part="x1.dat"]');
  await expect(missing).toHaveAttribute('data-preview', 'missing', LOAD);
  await expect(missing.locator('.part-why')).toBeVisible();
  await expect(missing.locator('.part-why')).toHaveAttribute('title', /\S/);
  await expect(missing).toHaveAttribute('aria-description', /^No picture: /);
  await expect(page.locator('.part-tile[data-part="3001.dat"]')).toHaveAttribute('data-preview', 'ready', LOAD);
  await expect(page.locator('.part-tile[data-part="3001.dat"] .part-why')).toBeHidden();
  const failed = page.locator('#part-failed');
  await expect(failed).toBeVisible();
  // one short line with the count (#101); the reason in full as its tooltip and on the card
  await expect(failed).toHaveText('1 without a picture');
  await expect(failed).toHaveAttribute('title', /^1 picture could not be drawn: Brick 1 x 9 \(x1\): /);
  expect(await page.locator('.palette-status').evaluate((p) => Math.round(p.getBoundingClientRect().height / parseFloat(getComputedStyle(p).lineHeight)))).toBe(1);
  await axe(page);
});
