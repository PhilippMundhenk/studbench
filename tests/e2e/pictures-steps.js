// Shared steps of the part picture tests (#154): a generated library in kids mode, the previewer's counters,
// the tiles on screen and a fast scroll.
import { expect, ready, LOAD } from './fixtures.js';

export const COUNT = 400;
const KIDS = JSON.stringify({ active: 'p1', list: [{ id: 'main', name: 'Family', kids: false }, { id: 'p1', name: 'Mia', kids: true }] });
/** A tablet held upright, with touch. */
export const TABLET = { viewport: { width: 820, height: 1180 }, hasTouch: true };

export async function open(page, library, { config = null } = {}) {
  await page.route('**/ldraw/**', library.handler);
  if (config) await page.route('**/config.json', (route) => route.fulfill({ json: config }));
  // every part of the generated group: the kids catalogue's size All (#156)
  await page.addInitScript((k) => { if (!localStorage.getItem('studbench.profiles')) { localStorage.setItem('studbench.profiles', k); localStorage.setItem('studbench.kidsCatalogue', JSON.stringify({ p1: { size: 'all' } })); } }, KIDS);
  await ready(page);
  await expect(page.locator('html')).toHaveAttribute('data-library', 'server', LOAD);
  await expect.poll(() => page.evaluate(() => window.studbench.partIndex?.length ?? 0), LOAD).toBe(library.count);
}

export const stats = (page) => page.evaluate(() => {
  const s = window.studbench.palette.previewer.stats;
  return { renders: s.renders, tints: s.tints, hits: s.hits, dropped: s.dropped, warm: s.warm, log: [...s.log] };
});

/** The parts of the tiles inside the scroller's view, and whether every one of them has its picture. */
export const onScreen = (page) => page.evaluate(() => {
  const box = document.querySelector('.palette-scroll').getBoundingClientRect();
  const tiles = [...document.querySelectorAll('.part-tile')].filter((t) => { const r = t.getBoundingClientRect(); return r.bottom > box.top && r.top < box.bottom; });
  return { parts: tiles.map((t) => t.dataset.part), drawn: tiles.length > 0 && tiles.every((t) => t.dataset.preview === 'ready') };
});
export const screenDrawn = async (page) => { await expect.poll(async () => (await onScreen(page)).drawn, LOAD).toBe(true); };

export async function openTechnic(page) {
  await page.locator('.group-tile[data-group="technic"]').click();
  await page.locator('.more-tile').click(); // the whole group, not the first 24 (#156)
  await expect(page.locator('.part-tile').nth(24)).toBeAttached();
  await page.locator('.palette-scroll').evaluate((el) => { el.scrollTop = 0; }); // from the start of the group
  await screenDrawn(page);
}

/** Scrolls to the end the way a fast finger does: page after page, without waiting for the pictures. */
export async function scrollToEnd(page) {
  await expect.poll(() => page.evaluate(() => {
    const s = document.querySelector('.palette-scroll');
    s.scrollTop = s.scrollHeight;
    return document.querySelectorAll('.part-tile').length;
  }), LOAD).toBe(COUNT + 1);
  await page.evaluate(() => { const s = document.querySelector('.palette-scroll'); s.scrollTop = s.scrollHeight; });
}

