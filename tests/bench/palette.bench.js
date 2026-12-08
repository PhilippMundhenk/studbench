// Benchmark (#90): the palette with a synthetic library index of 20,000 parts: until the list is shown
// after the library is ready, a search keystroke, a category, and drawing the next page of cards.
import { readFileSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect } from '@playwright/test';
import { FIXTURE_LIBRARY } from '../helpers/zip.js';

const ENTRIES = 20000;
const CATS = ['Brick', 'Plate', 'Tile', 'Slope', 'Technic', 'Minifig', 'Wheel', 'Panel'];
const INDEX = Array.from({ length: ENTRIES }, (_, i) => {
  const cat = CATS[i % CATS.length];
  return `b${i}.dat\t${cat} ${1 + (i % 6)} x ${1 + (i % 12)} variant ${i}\t\tPart`;
}).join('\n');

test('the palette with 20,000 parts', async ({ page }) => {
  await page.route('**/ldraw/**', (route) => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname.replace(/^\/ldraw\//, ''));
    if (path === 'studbench-parts.tsv') return route.fulfill({ status: 200, contentType: 'text/plain', body: INDEX });
    try {
      return route.fulfill({ status: 200, contentType: 'text/plain', body: readFileSync(join(FIXTURE_LIBRARY, path)) });
    } catch {
      return route.fulfill({ status: 404, body: 'Not found' });
    }
  });
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-library', 'server', { timeout: 30000 });
  const listed = Date.now();
  await expect(page.locator('#part-count')).toHaveText('20,000 parts', { timeout: 30000 });
  const list = Date.now() - listed;

  const result = await page.evaluate(() => {
    const search = document.getElementById('part-search');
    const category = document.getElementById('part-category');
    const time = (fn) => { const t = performance.now(); fn(); return performance.now() - t; };
    const keystroke = time(() => { search.value = 'slope 2 x'; search.dispatchEvent(new Event('input')); });
    search.value = '';
    search.dispatchEvent(new Event('input'));
    const filter = time(() => { category.value = 'Tile'; category.dispatchEvent(new Event('change')); });
    category.value = '';
    category.dispatchEvent(new Event('change'));
    const page = time(() => window.studbench.palette.showMore());
    return { keystroke, filter, page, cards: document.querySelectorAll('.part-tile').length };
  });
  const round = (n) => Math.round(n * 10) / 10;
  const lines = [
    `| Palette (${ENTRIES.toLocaleString('en')} parts) | Value |`, '| --- | --- |',
    `| list shown after the library is ready | ${list} ms |`,
    `| search keystroke | ${round(result.keystroke)} ms |`,
    `| category | ${round(result.filter)} ms |`,
    `| next page of cards | ${round(result.page)} ms |`,
  ];
  console.log(lines.join('\n'));
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Palette benchmark\n\n${lines.join('\n')}\n`);
  expect(result.cards).toBe(120);
  expect(result.keystroke).toBeLessThan(500);
});
