// Benchmark (#154): part pictures in a large group, kids mode on a tablet, with a generated library of 500
// simple parts (tests/helpers/many-parts.js): the time to the first screen of pictures, the time until the
// pictures are drawn after a fast scroll to the end, the long tasks while scrolling, and a second visit.
// #218: no fixed waits and no retries. Each visit waits for the app's signals: every tile seen by the
// palette's observer (data-near, #208/#209) and every tile near the view drawn, before the counters are
// read and before it scrolls; the previewer idle and the picture cache written (flush) before it leaves.
// The second visit must find the same tiles near the view, all from the cache.
import { appendFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { manyPartsLibrary } from '../helpers/many-parts.js';

const COUNT = 500;
const KIDS = JSON.stringify({ active: 'p1', list: [{ id: 'main', name: 'Family', kids: false }, { id: 'p1', name: 'Mia', kids: true }] });
test.use({ viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true });

test(`part pictures in a group of ${COUNT} parts`, async ({ page }) => {
  const library = manyPartsLibrary(COUNT);
  await page.route('**/ldraw/**', library.handler);
  await page.route('**/config.json', (route) => route.fulfill({ json: { pictureWarmup: 'off' } }));
  await page.addInitScript((k) => {
    if (!localStorage.getItem('studbench.profiles')) localStorage.setItem('studbench.profiles', k);
    localStorage.setItem('studbench.kidsCatalogue', JSON.stringify({ p1: { size: 'all' } })); // every generated part (#156)
    localStorage.setItem('studbench.gestureHelp', 'seen');
    window.longTasks = [];
    new PerformanceObserver((list) => window.longTasks.push(...list.getEntries().map((e) => e.duration))).observe({ type: 'longtask' });
    const onScreen = () => {
      const box = document.querySelector('.palette-scroll').getBoundingClientRect();
      const tiles = [...document.querySelectorAll('.part-tile')].filter((t) => { const r = t.getBoundingClientRect(); return r.bottom > box.top && r.top < box.bottom; });
      return tiles.length > 0 && tiles.every((t) => t.dataset.preview === 'ready' || t.dataset.preview === 'missing');
    };
    // ms from `since` to the first frame in which every tile on screen shows its picture
    window.drawnAfter = (since) => new Promise((done) => { const check = () => (onScreen() ? done(performance.now() - since) : requestAnimationFrame(check)); check(); });
    document.addEventListener('click', () => { window.clickAt = performance.now(); }, true);
  }, KIDS);

  async function visit() {
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-library', 'server', { timeout: 60000 });
    await expect.poll(() => page.evaluate(() => window.studbench.partIndex?.length ?? 0), { timeout: 60000 }).toBe(library.count);
    await page.locator('.group-tile[data-group="technic"]').click();
    await page.locator('.more-tile').click(); // the whole group, not the first 24 (#156); the time counts from here
    const first = await page.evaluate(() => window.drawnAfter(window.clickAt));
    // the tiles near the view (the observer's margin, not only the screen) are drawn too, so the first visit
    // keeps every picture the second one asks for first; a tile on its way is never counted half
    await page.waitForFunction(() => {
      const tiles = [...document.querySelectorAll('.part-tile')];
      return tiles.length > 0 && tiles.every((t) => t.dataset.near !== undefined)
        && tiles.filter((t) => t.dataset.near === 'true').every((t) => t.dataset.preview === 'ready' || t.dataset.preview === 'missing');
    }, null, { timeout: 60000 });
    const near = await page.evaluate(() => [...document.querySelectorAll('.part-tile[data-near="true"]')].map((t) => t.dataset.part).sort());
    const firstRenders = await page.evaluate(() => window.studbench.palette.previewer.stats.renders);
    const firstLog = await page.evaluate(() => [...window.studbench.palette.previewer.stats.log]); // "colour part" of each render
    await page.evaluate(() => { window.longTasks.length = 0; });
    const scrolled = performance.now();
    await expect.poll(() => page.evaluate(() => {
      const s = document.querySelector('.palette-scroll');
      s.scrollTop = s.scrollHeight;
      return document.querySelectorAll('.part-tile').length;
    }), { timeout: 60000 }).toBe(library.count);
    const scroll = performance.now() - scrolled; // how long the pages of tiles took to come
    const end = await page.evaluate(() => { const s = document.querySelector('.palette-scroll'); s.scrollTop = s.scrollHeight; return window.drawnAfter(performance.now()); });
    const result = await page.evaluate(() => ({ long: window.longTasks.slice(), stats: { ...window.studbench.palette.previewer.stats, log: undefined } }));
    // every picture under way is drawn and handed to the cache, then the cache is written: the cache's
    // write signal, not a guess, before the next visit
    await page.waitForFunction(() => !window.studbench.palette.previewer.busy, null, { timeout: 60000 });
    await page.evaluate(() => window.studbench.palette.previewer.flush());
    return { first, firstRenders, firstLog, near, scroll, end, ...result };
  }
  const one = await visit();
  const two = await visit();
  const ms = (n) => `${Math.round(n)} ms`;
  const tasks = (long) => `${long.length} (longest ${ms(Math.max(0, ...long))}, ${ms(long.reduce((a, b) => a + b, 0))} in all)`;
  const lines = [
    `| Part pictures (group of ${COUNT} parts, tablet, kids mode) | First visit | Second visit |`, '| --- | --- | --- |',
    `| first screen of pictures | ${ms(one.first)} | ${ms(two.first)} |`,
    `| fast scroll through every page of tiles | ${ms(one.scroll)} | ${ms(two.scroll)} |`,
    `| pictures drawn after the fast scroll to the end | ${ms(one.end)} | ${ms(two.end)} |`,
    `| long tasks while scrolling | ${tasks(one.long)} | ${tasks(two.long)} |`,
    `| pictures rendered / taken from the cache / dropped | ${one.stats.renders} / ${one.stats.hits} / ${one.stats.dropped} | ${two.stats.renders} / ${two.stats.hits} / ${two.stats.dropped} |`,
  ];
  console.log(lines.join('\n'));
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Part pictures benchmark\n\n${lines.join('\n')}\n`);
  expect(one.stats.renders).toBeLessThan(COUNT); // the tiles passed by were not all drawn
  expect(two.near, 'the second visit has the same tiles near the view').toEqual(one.near);
  // the second visit draws nothing before its first screen settled: every picture comes from the cache
  expect(two.firstLog, `drawn again on the second visit (near the view: ${one.near.join(' ')})`).toEqual([]);
});
