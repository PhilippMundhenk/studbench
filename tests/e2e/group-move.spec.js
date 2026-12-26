// Moving a group of parts as one (#210): every moving part shows as a ghost, the landing ignores the
// moving parts themselves (they are no ground for each other), the group keeps its shape and lands on
// studs, so nothing floats, and Undo is one step. By real touch on a tablet and a phone, grown-up and
// kids mode; by mouse (also a refused drop onto a tile); by keys and Turn.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, ready, LOAD, drawn } from './fixtures.js';
import { FIXTURE_LIBRARY } from '../helpers/zip.js';

const KIDS = JSON.stringify({ active: 'p1', list: [{ id: 'main', name: 'Family', kids: false }, { id: 'p1', name: 'Mia', kids: true }] });

async function start(page, { kids = false } = {}) {
  if (kids) await page.addInitScript((k) => { if (!localStorage.getItem('studbench.profiles')) localStorage.setItem('studbench.profiles', k); }, KIDS);
  await page.addInitScript(() => localStorage.setItem('studbench.gestureHelp', 'seen'));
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
// a point on the screen once the view is still: after a part went down or moved it may follow the build (#219)
const at = (page, x, y, z) => run(page, async (p) => {
  while (window.studbench.view.gliding) await new Promise((done) => { requestAnimationFrame(done); });
  return window.studbench.editor.screenPoint(p);
}, { x, y, z });
const selection = (page) => run(page, () => [...window.studbench.editor.state.selection].sort((a, b) => a - b));
const places = (page, ids) => run(page, (list) => list.map((i) => window.studbench.editor.model.get(i).position), ids);
/** The floating parts, by the app's own stability check (#40). */
const floating = (page) => run(page, async () => {
  const { checkStability } = await import('/js/stability.js');
  const { editor } = window.studbench;
  return checkStability(editor.model.parts, (part) => editor.sizes.get(part), editor.joints?.() ?? []).floating;
});
const row = (z, y = -24) => [-40, 0, 40].map((x) => ({ x, y, z }));
const tower = (x, z, bottom = -24) => [0, -24, -48].map((dy) => ({ x, y: bottom + dy, z }));
const ROW = [2, 3, 4];
const STACK = [5, 6, 7];

/**
 * A brick 2 x 4 (1) in front, three bricks 2 x 2 side by side behind it (2-4) and a stack of three
 * bricks 2 x 2 (5-7, bottom first) left of it, all on the baseplate; the view framed on them.
 */
async function build(page) {
  await run(page, ({ rowAt, towerAt }) => {
    const { model } = window.studbench.editor;
    model.add({ part: '3001.dat', colour: 1, position: { x: 80, y: -24, z: -60 } });
    for (const position of rowAt) model.add({ part: '3003.dat', colour: 4, position });
    for (const position of towerAt) model.add({ part: '3003.dat', colour: 14, position });
  }, { rowAt: row(40), towerAt: tower(-80, -60) });
  await expect.poll(() => drawn(page), LOAD).toBe(7);
  // the view stays where the test looks: moving a group is not about following the build (follow.spec.js, #219)
  await run(page, () => { window.studbench.view.resetView(); window.studbench.view.pauseFollow(); });
  expect(await floating(page)).toEqual([]);
}

/** While a drag is held: every selected part is hidden and shows as a ghost, and the landing fits. */
async function ghostsShown(page, n) {
  await expect.poll(() => run(page, () => {
    const { state, objects } = window.studbench.editor;
    if (state.mode !== 'dragging' || !state.ghost?.visible) return 'no ghost';
    return {
      ghosts: 1 + state.mates.filter((m) => m.object.visible).length,
      hidden: [...state.selection].every((id) => !objects.get(id).visible),
      valid: !!state.result?.valid,
    };
  }), LOAD).toEqual({ ghosts: n, hidden: true, valid: true });
}

// ---- by touch ----
async function fingers(page) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  return {
    down: (p) => send('touchStart', [[p.x, p.y]]),
    move: (p) => send('touchMove', [[p.x, p.y]]),
    up: () => send('touchEnd', []),
    async tap(p) { await send('touchStart', [[p.x, p.y]]); await send('touchEnd', []); },
  };
}

/** True when a finger at `point` lands on the 3D view itself, not on a button over it. */
const onView = (page, point) => page.evaluate((p) => document.elementFromPoint(p.x, p.y)?.id === 'scene', point);

/** Taps a point of the view until `read` gives `wanted` (a tap right after another may count as a double-tap). */
async function tapUntil(page, touch, point, read, wanted) {
  expect(await onView(page, point), `nothing covers the view at ${Math.round(point.x)}, ${Math.round(point.y)}`).toBe(true);
  await expect(async () => {
    if (JSON.stringify(await read()) !== JSON.stringify(wanted)) await touch.tap(point);
    expect(await read()).toEqual(wanted);
  }).toPass({ timeout: 15000 });
}

/** Selects three parts by touch: a tap, a long press (it turns on "Select more"), a tap. */
async function selectThree(page, touch, [first, second, third], ids) {
  await tapUntil(page, touch, first, () => selection(page), [ids[0]]);
  expect(await onView(page, second)).toBe(true);
  await touch.down(second);
  await expect.poll(() => selection(page)).toEqual([ids[0], ids[1]].sort((a, b) => a - b));
  await touch.up();
  await tapUntil(page, touch, third, () => selection(page), [...ids].sort((a, b) => a - b));
}

/**
 * Drags the selection by the part whose top is at `top` (LDraw) so that its foot lands on `dest`:
 * the finger keeps its offset to the part's foot (#136). Checks the ghosts before lifting.
 */
async function dragBy(page, touch, top, h, dest) {
  const from = await at(page, top.x, top.y, top.z);
  const foot = await at(page, top.x, top.y + h, top.z);
  const spot = await at(page, dest.x, dest.y, dest.z);
  const to = { x: spot.x - (foot.x - from.x), y: spot.y - (foot.y - from.y) };
  expect(await onView(page, from)).toBe(true);
  await touch.down(from);
  for (let i = 1; i <= 8; i += 1) await touch.move({ x: from.x + ((to.x - from.x) * i) / 8, y: from.y + ((to.y - from.y) * i) / 8 });
  await ghostsShown(page, 3);
  await touch.up();
}

const SCREENS = [
  ['a tablet', { width: 820, height: 1180 }],
  ['a phone', { width: 390, height: 844 }],
];

for (const [where, viewport] of SCREENS) {
  for (const kids of [false, true]) {
    test.describe(`a group moved by touch on ${where}${kids ? ', kids mode' : ''}`, () => {
      test.use({ viewport, hasTouch: true, isMobile: viewport.width < 800 });

      test('three side by side slide one stud, a stack of three goes onto a brick: nothing floats, Undo is one step', async ({ page }) => {
        test.setTimeout(90000);
        await start(page, { kids });
        await build(page);
        await run(page, () => document.getElementById('workspace').scrollIntoView({ block: 'center' }));
        const touch = await fingers(page);

        // three side by side: the middle one, then the left one by a long press, then the right one
        await selectThree(page, touch, [await at(page, 0, -24, 40), await at(page, -40, -24, 40), await at(page, 40, -24, 40)], [3, 2, 4]);
        // one stud back: they stay on the baseplate (#210: they ended one level up in the air)
        await dragBy(page, touch, { x: 0, y: -24, z: 40 }, 24, { x: 0, y: 0, z: 60 });
        await expect.poll(() => places(page, ROW)).toEqual(row(60));
        expect(await selection(page)).toEqual(ROW);
        expect(await floating(page)).toEqual([]);

        // Done, then the stack: its top, its middle (front face, long press), its bottom (front face)
        await expect(async () => {
          if ((await selection(page)).length) await page.locator('#touch-bar [data-action="done"]').tap();
          expect(await selection(page)).toEqual([]);
        }).toPass({ timeout: 15000 });
        await selectThree(page, touch, [await at(page, -80, -72, -60), await at(page, -80, -36, -80), await at(page, -80, -12, -80)], [7, 6, 5]);
        // onto the brick 2 x 4: one level up, its shape kept, on the brick's studs
        await dragBy(page, touch, { x: -80, y: -72, z: -60 }, 24, { x: 80, y: -24, z: -60 });
        await expect.poll(() => places(page, STACK)).toEqual(tower(80, -60, -48));
        expect(await floating(page)).toEqual([]);
        expect(await places(page, ROW)).toEqual(row(60));

        // one Undo puts the whole stack back, a second the row
        const undo = page.locator('#undo');
        await expect(async () => {
          if ((await places(page, [7]))[0].x !== -80) await undo.tap();
          expect(await places(page, STACK)).toEqual(tower(-80, -60));
        }).toPass({ timeout: 15000 });
        expect(await places(page, ROW)).toEqual(row(60));
        await expect(async () => {
          if ((await places(page, [3]))[0].z !== 40) await undo.tap();
          expect(await places(page, ROW)).toEqual(row(40));
        }).toPass({ timeout: 15000 });
        expect(await places(page, STACK)).toEqual(tower(-80, -60));
        expect(await floating(page)).toEqual([]);
      });
    });
  }
}

// ---- by mouse and keys ----
async function click(page, point, modifiers = []) {
  const p = await at(page, ...point);
  for (const m of modifiers) await page.keyboard.down(m);
  await page.mouse.click(p.x, p.y);
  for (const m of modifiers) await page.keyboard.up(m);
}

async function mouseDrag(page, from, to, { check = true } = {}) {
  const a = await at(page, ...from);
  const b = await at(page, ...to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 6 });
  if (check) await ghostsShown(page, 3);
  await page.mouse.up();
}

test('a group moved by mouse: one stud sideways and onto a brick, nothing floats, Undo is one step; a tile alone is refused', async ({ page }) => {
  await start(page);
  await build(page);
  const status = page.locator('#edit-status');

  await click(page, [0, -24, 40]);
  await click(page, [-40, -24, 40], ['Shift']);
  await click(page, [40, -24, 40], ['Shift']);
  expect(await selection(page)).toEqual(ROW);
  await mouseDrag(page, [0, -24, 40], [0, 0, 60]);
  await expect(status).toHaveText('Moved 3 parts.');
  expect(await places(page, ROW)).toEqual(row(60));

  await click(page, [-80, -72, -60]);
  await click(page, [-80, -36, -80], ['Shift']);
  await click(page, [-80, -12, -80], ['Shift']);
  expect(await selection(page)).toEqual(STACK);
  await mouseDrag(page, [-80, -72, -60], [80, -24, -60]);
  await expect(status).toHaveText('Moved 3 parts.');
  expect(await places(page, STACK)).toEqual(tower(80, -60, -48));
  expect(await floating(page)).toEqual([]);

  await page.keyboard.press('Control+z');
  await expect(status).toHaveText('Undid moving 3 parts.');
  expect(await places(page, STACK)).toEqual(tower(-80, -60));
  expect(await places(page, ROW)).toEqual(row(60));

  // a tile under the middle brick of the row only: no studs hold the group, it shows red and stays
  await run(page, () => window.studbench.editor.model.add({ part: '3069b.dat', colour: 15, position: { x: 200, y: -8, z: -60 } }));
  await expect.poll(() => drawn(page), LOAD).toBe(8);
  await click(page, [0, -24, 60]);
  await click(page, [-40, -24, 60], ['Shift']);
  await click(page, [40, -24, 60], ['Shift']);
  const a = await at(page, 0, -24, 60);
  const b = await at(page, 200, -8, -60);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 6 });
  await expect(page.locator('#ghost-status')).toHaveAttribute('data-state', 'error');
  await expect(page.locator('#ghost-status')).toContainText('there are no studs there to hold it');
  await page.mouse.up();
  await expect(status).toHaveText('Cannot move them: there are no studs there to hold it.');
  expect(await places(page, ROW)).toEqual(row(60));
});

test('a group moved by keys and turned settles on what is below it, as one step each; a clash is refused as a whole', async ({ page }) => {
  await start(page);
  await build(page);
  const status = page.locator('#edit-status');
  // three side by side turned first (the stack moved right would hide the right one): around their middle, still on the baseplate, one step
  await click(page, [0, -24, 40]);
  await click(page, [-40, -24, 40], ['Shift']);
  await click(page, [40, -24, 40], ['Shift']);
  await page.keyboard.press('r');
  await expect(status).toHaveText('Turned 3 parts.');
  expect(await places(page, ROW)).toEqual([80, 40, 0].map((z) => ({ x: 0, y: -24, z })));
  expect(await floating(page)).toEqual([]);
  await page.keyboard.press('Control+z');
  await expect(status).toHaveText('Undid turning 3 parts.');
  expect(await places(page, ROW)).toEqual(row(40));

  // the stack on the brick 2 x 4 (it reaches from x 40 to 120)
  await run(page, () => { const { model } = window.studbench.editor; for (const id of [5, 6, 7]) model.update(id, { position: { ...model.get(id).position, x: 60, y: model.get(id).position.y - 24 } }); });
  await click(page, [60, -96, -60]);
  await click(page, [60, -60, -80], ['Shift']);
  await click(page, [60, -36, -80], ['Shift']);
  expect(await selection(page)).toEqual(STACK);

  // along the brick it keeps its height
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => places(page, STACK)).toEqual(tower(80, -60, -48));
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => places(page, STACK)).toEqual(tower(120, -60, -48));
  // off the brick it comes down onto the baseplate as a whole: nothing floats
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => places(page, STACK)).toEqual(tower(140, -60));
  expect(await floating(page)).toEqual([]);
  // back into the brick at the baseplate's level: refused, nothing moves
  await page.keyboard.press('ArrowLeft');
  await expect(status).toHaveText('Cannot move them: it overlaps another part.');
  expect(await places(page, STACK)).toEqual(tower(140, -60));
  // one Undo: the step down is taken back in one
  await page.keyboard.press('Control+z');
  await expect(status).toHaveText('Undid moving 3 parts.');
  expect(await places(page, STACK)).toEqual(tower(120, -60, -48));
});
