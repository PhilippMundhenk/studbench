// Room for the handles and the context bar (#237), by real touch on a phone (both ways round), a tablet
// and an open foldable, for grown-ups and in kids mode. With eight parts and one selected by a tap:
// every other part can still be tapped (the handles and the bar leave each one a free top or side), the
// four arrows and ↑ / ↓ are in reach without pinching (on a phone held sideways too), and the context bar
// is never over the selection. A tap on an arrow moves one stud; tap, long press and tap select a row of
// three without moving anything. Where the handles have no room at all (the view right up close), the
// context bar carries the arrows and ↑ / ↓, so moving never needs a drag. The guard's checks
// (guard.js tappableParts, movesReachable) are the ones the screens guard runs on every screen.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, ready, LOAD, drawn, frames } from './fixtures.js';
import { movesReachable, noWords, tappableParts } from './guard.js';
import { FIXTURE_LIBRARY } from '../helpers/zip.js';
import { DOUBLE_TAP_MS } from '../../public/js/touch.js';

const KIDS = JSON.stringify({ active: 'p1', list: [{ id: 'main', name: 'Family', kids: false }, { id: 'p1', name: 'Mia', kids: true }] });

async function start(page, { kids = false } = {}) {
  if (kids) await page.addInitScript((k) => { if (!localStorage.getItem('studbench.profiles')) localStorage.setItem('studbench.profiles', k); }, KIDS);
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
  await expect(page.locator('html')).toHaveAttribute('data-kids', String(kids));
}

const run = (page, fn, arg) => page.evaluate(fn, arg);
const at = (page, p) => run(page, (q) => window.studbench.editor.screenPoint(q), p);
const selection = (page) => run(page, () => [...window.studbench.editor.state.selection].sort((a, b) => a - b));
const places = (page) => run(page, () => window.studbench.editor.model.parts.map((p) => `${p.position.x},${p.position.y},${p.position.z}`));
const onView = (page, p) => run(page, (q) => document.elementFromPoint(q.x, q.y)?.id === 'scene', p);
const pastDoubleTap = (page) => page.evaluate((ms) => new Promise((done) => { setTimeout(done, ms); }), DOUBLE_TAP_MS + 100);

// the review's test model: two 2 x 4 bricks, a stack of three 2 x 2 and a row of three 2 x 2
const EIGHT = [
  ['3001.dat', 4, 0, -24, 20], ['3001.dat', 1, 100, -24, 20], ['3003.dat', 14, -80, -24, 0], ['3003.dat', 2, -80, -48, 0],
  ['3003.dat', 15, -80, -72, 0], ['3003.dat', 4, 0, -24, -60], ['3003.dat', 4, 40, -24, -60], ['3003.dat', 4, 80, -24, -60],
].map(([part, colour, x, y, z]) => ({ part, colour, position: { x, y, z } }));

async function build(page, list) {
  await run(page, (parts) => { for (const p of parts) window.studbench.editor.model.add(p); }, list);
  await expect.poll(() => drawn(page), LOAD).toBe(list.length);
  await run(page, () => window.studbench.view.resetView());
  await frames(page, 2);
}

async function fingers(page) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  return {
    down: (p) => send('touchStart', [[p.x, p.y]]),
    up: () => send('touchEnd', []),
    async tap(p) { await send('touchStart', [[p.x, p.y]]); await send('touchEnd', []); },
  };
}

/** Taps the view at `point` until the selection is `wanted` (taps apart, so none is a double-tap). */
async function selectByTap(page, touch, point, wanted) {
  expect(await onView(page, point), 'nothing covers the part').toBe(true);
  await expect(async () => {
    if (JSON.stringify(await selection(page)) !== JSON.stringify(wanted)) {
      await pastDoubleTap(page);
      await touch.tap(point);
    }
    expect(await selection(page)).toEqual(wanted);
  }).toPass({ timeout: 15000 });
  await expect(page.locator('#touch-bar')).toBeVisible();
  await frames(page, 2);
}

/** A point of part `id` where the view itself is on top (its top, middle or a side), or null. */
const freePoint = (page, id) => run(page, (i) => {
  const { editor } = window.studbench;
  const p = editor.model.get(i);
  const h = editor.sizes.get(p.part)?.h ?? 0;
  const c = p.position;
  const points = [c, { ...c, y: c.y + h / 2 }, ...[[10, 0], [-10, 0], [0, 10], [0, -10]].map(([dx, dz]) => ({ x: c.x + dx, y: c.y + h / 2, z: c.z + dz }))];
  return points.map((q) => editor.screenPoint(q)).find((s) => document.elementFromPoint(s.x, s.y)?.id === 'scene') ?? null;
}, id);

const SCREENS = [
  ['a phone', { width: 390, height: 844 }],
  ['a phone held sideways', { width: 844, height: 390 }],
  ['a tablet in landscape', { width: 1180, height: 820 }],
  ['an open foldable', { width: 889, height: 560 }],
];

for (const [where, viewport] of SCREENS) {
  for (const kids of [false, true]) {
    test.describe(`room for the handles on ${where}${kids ? ', kids mode' : ''}`, () => {
      test.use({ viewport, hasTouch: true, isMobile: Math.min(viewport.width, viewport.height) < 500 });

      test('every other part stays tappable, the moves are in reach, a tap is one stud, and a row of three is selected by touch', async ({ page }) => {
        test.setTimeout(120000);
        await start(page, { kids });
        await build(page, EIGHT);
        // the parts a finger can tap before anything is selected (on a phone held sideways the build bar's +
        // may lie over one of them at the home view: that is the view's framing, not the handles)
        const all = (await tappableParts(page)).sort((a, b) => a - b);
        expect(all.length, 'the model starts with (nearly) every part tappable').toBeGreaterThanOrEqual(7);
        expect(all, 'the brick to select is tappable').toContain(1);
        const touch = await fingers(page);
        await selectByTap(page, touch, await freePoint(page, 1), [1]);

        // nothing to pinch: the arrows and ↑ / ↓ are there, every other part keeps a place to tap it
        await movesReachable(page, `${where}, one selected`);
        expect((await tappableParts(page)).sort((a, b) => a - b), 'every other part stays tappable').toEqual(all.filter((id) => id !== 1));
        if (kids) await noWords(page, 'room for the handles');

        // a tap on an arrow is one stud
        const right = page.locator('#handles [data-handle="right"]:visible, #touch-bar [data-action="right"]:visible').first();
        const before = await places(page);
        await right.tap();
        await expect.poll(async () => (await places(page)).filter((p, i) => p !== before[i]).length).toBe(1);
        const [x, , z] = (await places(page))[0].split(',').map(Number);
        expect(Math.abs(x - 0) + Math.abs(z - 20), 'one stud').toBe(20);
        await page.locator('#undo').tap();
        await expect.poll(() => places(page)).toEqual(before);

        // three by tap, long press and tap (the row, else what can be tapped): the handles and the bar catch none of these taps
        await page.locator('#touch-bar [data-action="done"]').tap();
        await expect(page.locator('#touch-bar')).toBeHidden();
        const group = [6, 7, 8, 2, 3, 4, 5].filter((id) => all.includes(id)).slice(0, 3);
        await selectByTap(page, touch, await freePoint(page, group[0]), [group[0]]);
        const second = await freePoint(page, group[1]);
        expect(second, 'the second part is free to press').not.toBeNull();
        await touch.down(second);
        await expect.poll(() => selection(page)).toEqual(group.slice(0, 2).sort((a, b) => a - b));
        await touch.up();
        await frames(page, 2);
        const third = await freePoint(page, group[2]);
        expect(third, 'the third part is free to tap').not.toBeNull();
        await pastDoubleTap(page);
        await touch.tap(third);
        await expect.poll(() => selection(page)).toEqual([...group].sort((a, b) => a - b));
        await frames(page, 2);
        expect(await places(page), 'nothing moved').toEqual(before);
        // three selected take more room (on a phone the bar may then have to lie over a part rather than
        // over the selection); the moves stay in reach
        await movesReachable(page, `${where}, three selected`);
      });
    });
  }
}

test.describe('no room for the handles at all, a phone held sideways in kids mode', () => {
  test.use({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });

  test('the context bar carries the arrows and ↑ / ↓: one tap moves the selection one level', async ({ page }) => {
    test.setTimeout(90000);
    await start(page, { kids: true });
    await build(page, EIGHT.slice(0, 2));
    // the view right up close on both bricks: together they fill it
    await run(page, () => {
      const { view } = window.studbench;
      view.pauseFollow();
      view.camera.position.sub(view.controls.target).multiplyScalar(0.3).add(view.controls.target);
      view.controls.update();
    });
    await frames(page, 2);
    const touch = await fingers(page);
    await selectByTap(page, touch, await at(page, EIGHT[0].position), [1]);
    await run(page, () => window.studbench.editor.selectIds([1, 2], 1));
    await expect(page.locator('#touch-bar')).toHaveAttribute('data-show', /^left away toward right up down/);
    await expect(page.locator('#handles')).toBeHidden();
    await movesReachable(page, 'right up close');
    const bar = (id) => page.locator(`#touch-bar [data-action="${id}"]`);
    // each arrow's icon points where it moves on the screen, as on the handles
    expect(await bar('left').locator('.icon').evaluate((el) => el.style.transform)).toMatch(/^rotate\(-?\d+deg\)$/);
    await noWords(page, 'moves in the bar');
    await bar('up').tap();
    await expect.poll(() => places(page)).toEqual(['0,-48,20', '100,-48,20']);
  });
});
