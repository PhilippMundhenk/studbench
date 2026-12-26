// A part tile dragged into the view by real touch (#242, #211), for grown-ups and in kids mode, on a
// phone held upright (the parts in the bottom sheet, the view above them) and, the same three ways,
// beside the side palette on a phone held sideways, a tablet and an open foldable:
// - straight to the spot (on the phone: straight up out of the sheet), after a short hold, and a
//   little sideways first: each time the part goes down where the finger lifts;
// - in the sheet a swipe up that stays in the sheet scrolls the list and places nothing; a tap on a
//   tile still starts placing.
import { test, expect, frames } from './fixtures.js';
import { start } from './guard.js';
import { PICKUP_MS } from '../../public/js/touch.js';

const run = (page, fn, arg) => page.evaluate(fn, arg);
const size = (page) => run(page, () => window.studbench.editor.model.size);
const mode = (page) => run(page, () => window.studbench.editor.state.mode);

async function fingers(page) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  return { down: (p) => send('touchStart', [[p.x, p.y]]), move: (p) => send('touchMove', [[p.x, p.y]]), up: () => send('touchEnd', []) };
}

/** A part tile the finger can reach: its middle (its upper part on a phone's sheet) is on top. */
async function tile(page) {
  for (let i = 0; i < 3; i += 1) {
    const at = await page.locator('.part-tile:visible').evaluateAll((els) => {
      for (const e of els) {
        const r = e.getBoundingClientRect();
        const x = r.left + r.width / 2;
        const y = r.top + Math.min(r.height / 2, 30);
        if (y > 0 && y < innerHeight && e.contains(document.elementFromPoint(x, y))) return { x, y, part: e.dataset.part };
      }
      return null;
    });
    if (at) return at;
    await page.locator('.group-tile:visible').first().click(); // kids: into a group of parts
    await frames(page, 2);
  }
  throw new Error('no part tile in reach');
}

/** A free spot on the view (the view itself is on top), away from its edges. */
const spot = (page) => run(page, () => {
  const v = document.getElementById('scene').getBoundingClientRect();
  const [x0, x1, y0, y1] = [Math.max(0, v.left), Math.min(innerWidth, v.right), Math.max(0, v.top), Math.min(innerHeight, v.bottom)];
  for (const fy of [0.55, 0.45, 0.65, 0.35]) {
    for (const fx of [0.5, 0.4, 0.6]) {
      const p = { x: x0 + (x1 - x0) * fx, y: y0 + (y1 - y0) * fy };
      if (document.elementFromPoint(p.x, p.y)?.id === 'scene') return p;
    }
  }
  return null;
});

/** The finger: down on `from`, optionally held, optionally a little sideways, then on to `to`, held a moment, lifted. */
async function drag(page, touch, from, to, { hold = 0, side = 0 } = {}) {
  await touch.down(from);
  if (hold) await page.waitForTimeout(hold);
  for (let i = 1; i <= 4 && side; i += 1) await touch.move({ x: from.x + (side * i) / 4, y: from.y });
  const s = { x: from.x + side, y: from.y };
  for (let i = 1; i <= 12; i += 1) await touch.move({ x: s.x + ((to.x - s.x) * i) / 12, y: s.y + ((to.y - s.y) * i) / 12 });
  // the ghost under the finger (the part goes down there), read just before the lift once it has
  // caught up with the finger's last move
  const aim = () => run(page, () => (window.studbench.editor.state.ghost?.visible ? JSON.stringify(window.studbench.editor.state.result?.position) : null));
  let aimed = null;
  await expect(async () => {
    const a = await aim();
    await frames(page, 4);
    expect(a).not.toBeNull();
    expect(await aim()).toBe(a);
    aimed = JSON.parse(a);
  }).toPass({ timeout: 10000 });
  await touch.up();
  return aimed;
}

const SCREENS = [
  ['a phone', { width: 390, height: 844 }],
  ['a phone held sideways', { width: 844, height: 390 }],
  ['a tablet in landscape', { width: 1180, height: 820 }],
  ['an open foldable', { width: 889, height: 560 }],
];

for (const [where, viewport] of SCREENS) {
  for (const kids of [false, true]) {
    test.describe(`a tile dragged into the view on ${where}${kids ? ', kids mode' : ''}`, () => {
      test.use({ viewport, hasTouch: true, isMobile: Math.min(viewport.width, viewport.height) < 500 });

      test('straight to the spot, after a hold and sideways first: the part goes down where the finger lifts', async ({ page }) => {
        test.setTimeout(120000);
        await start(page, { kids });
        const touch = await fingers(page);
        for (const way of [{}, { hold: PICKUP_MS + 200 }, { side: 40 }]) {
          const what = JSON.stringify(way);
          const from = await tile(page);
          const to = await spot(page);
          expect(to, 'a free spot on the view').not.toBeNull();
          const before = await size(page);
          const aimed = await drag(page, touch, from, to, way);
          await expect.poll(() => size(page), what).toBe(before + 1);
          const placed = await run(page, () => window.studbench.editor.model.parts.at(-1));
          expect(placed.part, what).toBe(from.part);
          expect({ x: placed.position.x, z: placed.position.z }, `${what}: where the finger lifted`).toEqual({ x: aimed.x, z: aimed.z });
          if (await page.locator('#place-done').isVisible()) await page.locator('#place-done').tap();
          await expect.poll(() => mode(page)).toBe('idle');
        }
      });
    });
  }
}

test.describe('the bottom sheet on a phone held upright', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('a swipe up that stays in the sheet scrolls the list and places nothing; a tap still starts placing', async ({ page }) => {
    test.setTimeout(90000);
    await start(page);
    await page.locator('#palette-handle').tap();
    await page.locator('#palette-handle').tap();
    await expect(page.locator('html')).toHaveAttribute('data-sheet', 'full');
    const touch = await fingers(page);
    const from = await tile(page);
    const list = page.locator('#palette .palette-scroll');
    const top = await run(page, () => document.getElementById('palette').getBoundingClientRect().top);
    const before = await list.evaluate((el) => el.scrollTop);
    const to = { x: from.x, y: Math.max(top + 30, from.y - 160) };
    await touch.down(from);
    for (let i = 1; i <= 8; i += 1) await touch.move({ x: from.x, y: from.y + ((to.y - from.y) * i) / 8 });
    await touch.up();
    await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBeGreaterThan(before);
    expect(await mode(page), 'a scroll is no tap').toBe('idle');
    expect(await size(page)).toBe(5);
    // a tap on a tile starts placing with its part
    const again = await tile(page);
    await touch.down(again);
    await touch.up();
    await expect.poll(() => run(page, () => window.studbench.editor.state.spec?.part ?? null)).toBe(again.part);
    await expect.poll(() => mode(page)).toBe('placing');
  });
});

test.describe('the side palette on a tablet', () => {
  test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: false });

  test('a quick swipe up on a tile still scrolls the list there and starts nothing (#211)', async ({ page }) => {
    await start(page);
    const touch = await fingers(page);
    const from = await tile(page);
    // sent together, so a slow runner does not stretch it past PICKUP_MS into a hold
    const swipe = [touch.down(from)];
    for (let i = 1; i <= 4; i += 1) swipe.push(touch.move({ x: from.x, y: from.y - i * 8 }));
    swipe.push(touch.up());
    await Promise.all(swipe);
    await frames(page, 2);
    expect(await mode(page)).toBe('idle');
    expect(await size(page)).toBe(5);
  });
});
