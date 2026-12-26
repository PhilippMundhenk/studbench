// Handles on the selection (#212), by real touch on a phone (both ways round), a tablet and an open
// foldable, for grown-ups and in kids mode, and by mouse: a brick moves one stud each way (the arrows
// follow the view: "right" is the screen's right), one level up and down (down lands on what is below,
// or is refused with the reason), a held arrow repeats until something is in the way, Turn and Tip, and
// each tap is one undo step with a short buzz. The handles are at least 48 px (kids 64 px, 56 on phones), never over
// the selection, never under the finger, never covered, inside the view; the context bar has no Turn
// while they show. A group moves as one; Turn shows what it does (bend a hinge, swivel a turntable) and
// the angle; grown-ups' "…" holds Mirror, Group and Ungroup. axe clean, and kids mode shows no words.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, atLeast, ready, axe, LOAD, drawn, frames } from './fixtures.js';
import { noWords } from './guard.js';
import { FIXTURE_LIBRARY } from '../helpers/zip.js';
import { DOUBLE_TAP_MS } from '../../public/js/touch.js';

const KIDS = JSON.stringify({ active: 'p1', list: [{ id: 'main', name: 'Family', kids: false }, { id: 'p1', name: 'Mia', kids: true }] });

async function start(page, { kids = false } = {}) {
  await page.addInitScript(() => {
    window.buzzes = 0;
    Object.defineProperty(Navigator.prototype, 'vibrate', { configurable: true, value: () => { window.buzzes += 1; return true; } });
  });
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
const part = (page, id) => run(page, (i) => { const p = window.studbench.editor.model.get(i); return { ...p.position, rotation: p.rotation, tilt: p.tilt ?? 0, group: p.group ?? null }; }, id);
const selection = (page) => run(page, () => [...window.studbench.editor.state.selection].sort((a, b) => a - b));
const buzzes = (page) => run(page, () => window.buzzes);
const status = (page) => page.locator('#edit-status');
const handle = (page, id) => page.locator(`#handles [data-handle="${id}"]`);

/** Builds parts (model.add, as a model opened from a file) and frames the view on them. */
async function build(page, list) {
  await run(page, (parts) => { for (const p of parts) window.studbench.editor.model.add(p); }, list);
  await expect.poll(() => drawn(page), LOAD).toBe(list.length);
  await run(page, () => window.studbench.view.resetView());
  await run(page, () => document.getElementById('workspace').scrollIntoView({ block: 'center' }));
}

let fingersNow = null; // the test's fingers, for a pinch when the handles need room

// real touch events through the browser
async function fingers(page) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  fingersNow = {
    down: (p) => send('touchStart', [[p.x, p.y]]),
    up: () => send('touchEnd', []),
    async tap(p) { await send('touchStart', [[p.x, p.y]]); await send('touchEnd', []); },
    /** Two fingers from a and b move `by` px towards each other: the view zooms out. */
    async pinch(a, b, by) {
      await send('touchStart', [[a.x, a.y], [b.x, b.y]]);
      for (let i = 1; i <= 6; i += 1) await send('touchMove', [[a.x + (by * i) / 6, a.y], [b.x - (by * i) / 6, b.y]]);
      await send('touchEnd', []);
    },
  };
  return fingersNow;
}

const onView = (page, p) => page.evaluate((q) => document.elementFromPoint(q.x, q.y)?.id === 'scene', p);

/** A point of the brick at `p` (its top, or a little in from its edges) where the view itself is on top. */
async function freeAt(page, p) {
  for (const [dx, dy, dz] of [[0, 0, 0], [0, 12, 0], [-10, 12, 0], [10, 12, 0], [0, 12, -10], [0, 12, 10], [-10, 0, 0], [10, 0, 0]]) {
    const q = await at(page, { x: p.x + dx, y: p.y + dy, z: p.z + dz });
    if (await onView(page, q)) return q;
  }
  return at(page, p);
}

/**
 * The handles beside the selection. Where the view is too close for them (a phone held sideways, a
 * group seen big) the view does not jump by itself: as a user would, two fingers pinch it out a little
 * until they come.
 */
async function roomForHandles(page, touch = fingersNow) {
  const pad = page.locator('#handles');
  for (let i = 0; i < 6; i += 1) {
    // the app places them after the selection's next frame
    if (await pad.isVisible() || await expect(pad).toBeVisible({ timeout: 1000 }).then(() => true, () => false)) return i > 0;
    const v = await page.locator('#scene').boundingBox();
    const { width, height } = page.viewportSize();
    const top = Math.max(v.y, 0);
    const bottom = Math.min(v.y + v.height, height);
    const cx = Math.min(v.x + v.width / 2, width / 2);
    let pair = null;
    for (const y of [0.5, 0.35, 0.65, 0.2, 0.8].map((f) => top + (bottom - top) * f)) {
      const a = { x: cx - 80, y };
      const b = { x: cx + 80, y };
      if (await onView(page, a) && await onView(page, b)) { pair = [a, b]; break; }
    }
    expect(pair, 'two fingers find room on the view').not.toBeNull();
    await touch.pinch(pair[0], pair[1], 40);
  }
  await expect(pad).toBeVisible();
  return true;
}

const pastDoubleTap = (page) => page.evaluate((ms) => new Promise((done) => { setTimeout(done, ms); }), DOUBLE_TAP_MS + 100);

/**
 * Taps the view at `point` (on the view itself, nothing over it) until the selection is `wanted`: a
 * second tap on the same spot picks the next part there (#174); taps are apart, so none is a double-tap.
 */
async function selectByTap(page, touch, point, wanted) {
  expect(await onView(page, point), 'nothing covers the part').toBe(true);
  await expect(async () => {
    if (JSON.stringify(await selection(page)) !== JSON.stringify(wanted)) {
      await pastDoubleTap(page);
      await touch.tap(point);
    }
    expect(await selection(page)).toEqual(wanted);
  }).toPass({ timeout: 15000 });
  // the finger that selected: the handles keep clear of it, until the view moves
  return (await roomForHandles(page, touch)) ? null : point;
}

/** The screen rect of the selected parts (their drawn boxes), in client px. */
const selectionRect = (page) => run(page, () => {
  const { editor, view } = window.studbench;
  const { THREE, camera } = view;
  const rect = view.renderer.domElement.getBoundingClientRect();
  const r = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  for (const id of editor.state.selection) {
    const b = new THREE.Box3().setFromObject(editor.objects.get(id));
    for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) {
      const v = new THREE.Vector3(x, y, z).project(camera);
      const sx = rect.left + ((v.x + 1) / 2) * rect.width;
      const sy = rect.top + ((1 - v.y) / 2) * rect.height;
      r.left = Math.min(r.left, sx); r.right = Math.max(r.right, sx); r.top = Math.min(r.top, sy); r.bottom = Math.max(r.bottom, sy);
    }
  }
  return r;
});

/**
 * Every visible handle: big enough, inside the screen and the view, the topmost thing at its middle (not
 * covered), not over the selection and not under the finger that selected it.
 */
async function handlesFree(page, kids, finger, what) {
  const min = kids ? 56 : 48; // kids 64 px, 56 on a phone either way round (#237)
  const sel = await selectionRect(page);
  const problems = await page.evaluate(({ sel, finger }) => {
    const out = [];
    const view = document.getElementById('scene').getBoundingClientRect();
    for (const b of document.querySelectorAll('#handles .handle')) {
      if (!b.checkVisibility()) continue;
      const r = b.getBoundingClientRect();
      const name = b.dataset.handle;
      if (r.left < Math.max(0, view.left) - 1 || r.top < Math.max(0, view.top) - 1 || r.right > Math.min(innerWidth, view.right) + 1 || r.bottom > Math.min(innerHeight, view.bottom) + 1) out.push(`${name} is outside the view`);
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (!top || !b.contains(top)) out.push(`${name} is covered by ${top?.id || top?.className || top?.tagName}`);
      if (r.left < sel.right && r.right > sel.left && r.top < sel.bottom && r.bottom > sel.top) out.push(`${name} covers the selection`);
      if (finger && finger.x >= r.left && finger.x <= r.right && finger.y >= r.top && finger.y <= r.bottom) out.push(`${name} is under the finger`);
    }
    return out;
  }, { sel, finger });
  expect(problems, what).toEqual([]);
  for (const b of await page.locator('#handles .handle:visible').all()) {
    const box = await b.boundingBox();
    atLeast(box.width, min, `${await b.getAttribute('data-handle')} is wide enough`);
    atLeast(box.height, min, `${await b.getAttribute('data-handle')} is high enough`);
  }
}

/** Which way one stud of `step` [dx, dz] goes on the screen now, at the part `id`. */
async function screenStep(page, id, [dx, dz]) {
  const p = await part(page, id);
  const a = await at(page, { x: p.x, y: p.y, z: p.z });
  const b = await at(page, { x: p.x + dx * 20, y: p.y, z: p.z + dz * 20 });
  return { x: b.x - a.x, y: b.y - a.y };
}

/** Taps a handle (after making room for the handles where they have none). */
async function tapHandle(page, name) {
  await roomForHandles(page);
  await handle(page, name).tap();
}

/** Taps a handle and waits until part `id` is `wanted` (one step: one buzz). */
async function step(page, id, name, wanted) {
  await roomForHandles(page); // a part grown on the screen (tipped, nearer) may leave no room beside it
  const before = await buzzes(page);
  await handle(page, name).tap();
  await expect.poll(async () => { const p = await part(page, id); return Object.fromEntries(Object.keys(wanted).map((k) => [k, p[k]])); }).toEqual(wanted);
  expect(await buzzes(page), `${name}: one buzz`).toBe(before + 1);
}

/** Taps a handle whose step is refused: nothing moves, no buzz, and the status says why. */
async function refused(page, id, name, reason) {
  await roomForHandles(page);
  const before = await part(page, id);
  const n = await buzzes(page);
  await handle(page, name).tap();
  await expect(status(page)).toHaveAttribute('data-state', 'error');
  await expect(status(page)).toContainText(reason);
  await frames(page, 4);
  expect(await part(page, id)).toEqual(before);
  expect(await buzzes(page)).toBe(n);
}

const dir = async (page, name) => [Number(await handle(page, name).getAttribute('data-dx')), Number(await handle(page, name).getAttribute('data-dz'))];

const A = { part: '3001.dat', colour: 4, position: { x: 0, y: -24, z: 20 } }; // brick 2 x 4 (id 1)
const B = { part: '3003.dat', colour: 1, position: { x: 100, y: -24, z: 20 } }; // brick 2 x 2 (id 2), 5 studs to its right

const SCREENS = [
  ['a phone', { width: 390, height: 844 }],
  ['a phone held sideways', { width: 844, height: 390 }],
  ['a tablet', { width: 820, height: 1180 }],
  ['an open foldable', { width: 889, height: 560 }],
];

for (const [where, viewport] of SCREENS) {
  for (const kids of [false, true]) {
    test.describe(`handles by touch on ${where}${kids ? ', kids mode' : ''}`, () => {
      test.use({ viewport, hasTouch: true, isMobile: Math.min(viewport.width, viewport.height) < 500 });

      test('a stud each way, a level up and down, refused moves with the reason, a held arrow, Turn, Tip and Undo', async ({ page }) => {
        test.setTimeout(120000);
        await start(page, { kids });
        await build(page, [A, B]);
        const touch = await fingers(page);
        const tapped = await selectByTap(page, touch, await at(page, A.position), [1]);

        // the handles: the arrows, ↑ / ↓, Turn and Tip (kids: Tip as a picture, no "…"); the bar has no Turn
        for (const name of ['left', 'right', 'away', 'toward', 'up', 'down', 'turn', 'tip']) await expect(handle(page, name)).toBeVisible();
        await expect(handle(page, 'more')).toBeVisible({ visible: !kids });
        await expect(page.locator('#touch-bar')).toBeVisible();
        await expect(page.locator('#touch-bar [data-action="rotate"]')).toBeHidden();
        await handlesFree(page, kids, tapped, 'selected');
        await axe(page);
        if (kids) await noWords(page, 'handles');

        // one stud each way, as the screen shows it: right goes right, away goes up the screen
        const start0 = await part(page, 1);
        const moved = { x: start0.x, z: start0.z };
        for (const name of ['right', 'away', 'left', 'toward']) {
          const [dx, dz] = await dir(page, name);
          expect(Math.abs(dx) + Math.abs(dz), `${name} moves along one axis`).toBe(1);
          const s = await screenStep(page, 1, [dx, dz]);
          if (name === 'right') expect(s.x).toBeGreaterThan(0);
          if (name === 'left') expect(s.x).toBeLessThan(0);
          if (name === 'away') expect(s.y).toBeLessThan(0);
          if (name === 'toward') expect(s.y).toBeGreaterThan(0);
          moved.x += dx * 20;
          moved.z += dz * 20;
          await step(page, 1, name, { x: moved.x, y: -24, z: moved.z });
          await handlesFree(page, kids, null, `after ${name}`);
        }
        expect(moved).toEqual({ x: 0, z: 20 }); // right, away, left, towards: back where it was

        // each tap is one undo step
        const [tdx, tdz] = await dir(page, 'toward');
        await page.locator('#undo').tap();
        await expect.poll(() => part(page, 1)).toMatchObject({ x: -tdx * 20 + 0, y: -24, z: 20 - tdz * 20 + 0 });
        await step(page, 1, 'toward', { x: 0, z: 20 });

        // a level up (it may float), a level down onto the plate, then down is refused: it stands on the plate
        await step(page, 1, 'up', { y: -48 });
        await step(page, 1, 'down', { y: -24 });
        await refused(page, 1, 'down', 'it already stands on something');

        // a held arrow steps on until the brick on the right is in the way, then says why
        expect(await dir(page, 'right'), 'the start view looks at the model from the front: right is +X').toEqual([1, 0]);
        {
          await roomForHandles(page);
          const right = await handle(page, 'right').boundingBox();
          const n = await buzzes(page);
          await touch.down({ x: right.x + right.width / 2, y: right.y + right.height / 2 });
          await expect.poll(() => part(page, 1), LOAD).toMatchObject({ x: 40 });
          await expect(status(page)).toContainText('it overlaps another part');
          await touch.up();
          await frames(page, 10);
          expect((await part(page, 1)).x, 'no step after the finger lifts').toBe(40);
          expect(await buzzes(page)).toBe(n + 2);
          await page.locator('#undo').tap(); // one stud back: each step is its own undo step
          await expect.poll(() => part(page, 1)).toMatchObject({ x: 20 });

          // up, two studs over the brick on the right: down is refused, it stands on that brick
          await step(page, 1, 'up', { y: -48 });
          await step(page, 1, 'right', { x: 40 });
          await step(page, 1, 'right', { x: 60 });
          await refused(page, 1, 'down', 'it already stands on something');
          // one more level up, then down lands on that brick again
          await step(page, 1, 'up', { y: -72 });
          await step(page, 1, 'down', { y: -48 });
        }

        // Turn: a quarter, its angle on the handle (grown-ups also as a number)
        const turn = handle(page, 'turn');
        await expect(turn).toHaveAttribute('data-turn', 'turn');
        const r0 = (await part(page, 1)).rotation;
        await step(page, 1, 'turn', { rotation: r0 + 1 });
        await expect(turn).toHaveAttribute('data-angle', String(((r0 + 1) % 4) * 90));
        await expect(turn.locator('.handle-angle')).toBeVisible({ visible: !kids });
        if (!kids) await expect(turn.locator('.handle-angle')).toHaveText(`${((r0 + 1) % 4) * 90}°`);

        // Tip over, and Undo stands it up again
        const n = await buzzes(page);
        await tapHandle(page, 'tip');
        await expect.poll(async () => (await part(page, 1)).tilt).not.toBe(0);
        expect(await buzzes(page)).toBe(n + 1);
        await page.locator('#undo').tap();
        await expect.poll(async () => (await part(page, 1)).tilt).toBe(0);
        await handlesFree(page, kids, null, 'at the end');
        await axe(page);
        if (kids) await noWords(page, 'handles at the end');

        // grown-ups: "…" opens Mirror, Group and Ungroup next to the handles
        if (!kids) {
          await tapHandle(page, 'more');
          const menu = page.locator('#handles-menu');
          await expect(menu).toBeVisible();
          await expect(handle(page, 'more')).toHaveAttribute('aria-expanded', 'true');
          await menu.locator('[data-action="group"]').tap();
          await expect(menu).toBeHidden();
          await expect.poll(async () => (await part(page, 1)).group).not.toBeNull();
          await tapHandle(page, 'more');
          await menu.locator('[data-action="ungroup"]').tap();
          await expect.poll(async () => (await part(page, 1)).group).toBeNull();
          await tapHandle(page, 'more');
          await expect(menu).toBeVisible();
          await page.keyboard.press('Escape');
          await expect(menu).toBeHidden();
        }

        // Done: no selection, no handles
        await page.locator('#touch-bar [data-action="done"]').tap();
        await expect(page.locator('#handles')).toBeHidden();
      });
    });
  }
}

for (const [where, viewport, kids] of [['a tablet', { width: 820, height: 1180 }, false], ['a phone', { width: 390, height: 844 }, true]]) {
  test.describe(`a group on the handles, on ${where}${kids ? ', kids mode' : ''}`, () => {
    test.use({ viewport, hasTouch: true, isMobile: Math.min(viewport.width, viewport.height) < 500 });

    test('two parts move one stud and a level as one, each tap one undo step; Tip is for one part only', async ({ page }) => {
      test.setTimeout(90000);
      await start(page, { kids });
      await build(page, [
        { part: '3003.dat', colour: 4, position: { x: -20, y: -24, z: 0 } },
        { part: '3003.dat', colour: 4, position: { x: 20, y: -24, z: 0 } },
      ]);
      const touch = await fingers(page);
      const first = await at(page, { x: -20, y: -24, z: 0 });
      await selectByTap(page, touch, first, [1]);
      // a long press adds the second part (where it is free: the handles may lie over its top, #237)
      const second = await freeAt(page, { x: 20, y: -24, z: 0 });
      await touch.down(second);
      await expect.poll(() => selection(page)).toEqual([1, 2]);
      await touch.up();
      const pinched = await roomForHandles(page, touch);
      await expect(handle(page, 'tip')).toBeHidden();
      await expect(handle(page, 'turn')).not.toHaveAttribute('data-angle', /\d/);
      await handlesFree(page, kids, pinched ? null : second, 'two selected');

      const [dx, dz] = await dir(page, 'right');
      const both = async () => [await part(page, 1), await part(page, 2)].map((p) => `${p.x},${p.y},${p.z}`);
      await tapHandle(page, 'right');
      await expect.poll(both).toEqual([`${-20 + dx * 20},-24,${dz * 20}`, `${20 + dx * 20},-24,${dz * 20}`]);
      await tapHandle(page, 'up');
      await expect.poll(both).toEqual([`${-20 + dx * 20},-48,${dz * 20}`, `${20 + dx * 20},-48,${dz * 20}`]);
      await tapHandle(page, 'down'); // lands on the plate as one (#210)
      await expect.poll(both).toEqual([`${-20 + dx * 20},-24,${dz * 20}`, `${20 + dx * 20},-24,${dz * 20}`]);
      await tapHandle(page, 'down');
      await expect(status(page)).toContainText('it already stands on something');
      // Undo: the level down, then the level up, then the stud, one at a time
      await page.locator('#undo').tap();
      await expect.poll(both).toEqual([`${-20 + dx * 20},-48,${dz * 20}`, `${20 + dx * 20},-48,${dz * 20}`]);
      await page.locator('#undo').tap();
      await page.locator('#undo').tap();
      await expect.poll(both).toEqual(['-20,-24,0', '20,-24,0']);
      expect(await selection(page)).toEqual([1, 2]);
      if (kids) await noWords(page, 'a group on the handles');
    });
  });
}

test.describe('handles and placing', () => {
  test.use({ viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: false });

  test('no handles while a finger aims a part (#211); after Done the part placed last has them', async ({ page }) => {
    test.setTimeout(90000);
    await start(page);
    await build(page, [A]);
    const touch = await fingers(page);
    await page.locator('.part-tile[data-part="3003.dat"]').first().tap();
    await expect.poll(() => run(page, () => window.studbench.editor.state.mode)).toBe('placing');
    let spot = null;
    for (const [x, z] of [[-100, -60], [-100, 60], [100, -60], [-60, -100], [60, 100]]) {
      const p = await at(page, { x, y: 0, z });
      if (await onView(page, p)) { spot = p; break; }
    }
    expect(spot, 'a free spot on the plate').not.toBeNull();
    await touch.down(spot);
    await expect.poll(() => run(page, () => !!window.studbench.editor.state.ghost?.visible)).toBe(true);
    await expect(page.locator('#handles')).toBeHidden();
    await touch.up();
    await expect.poll(() => drawn(page), LOAD).toBe(2);
    await expect(page.locator('#handles')).toBeHidden();
    await page.locator('#place-done').tap();
    await expect.poll(() => selection(page)).toEqual([2]);
    await roomForHandles(page, touch);
    await expect(page.locator('#touch-bar [data-action="rotate"]')).toBeHidden();
  });
});

test.describe('what Turn does, on the handles', () => {
  test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: false });

  test('a hinge top bends, a turntable top swivels, each with its own icon and its angle', async ({ page }) => {
    test.setTimeout(90000);
    await start(page);
    await build(page, [
      { part: '3937.dat', colour: 7, position: { x: 0, y: -24, z: 0 } }, // hinge brick base (1) and its top (2)
      { part: '3938.dat', colour: 4, position: { x: 0, y: -24, z: 0 } },
      { part: '3680.dat', colour: 7, position: { x: 100, y: -8, z: 0 } }, // turntable base (3) and its top (4)
      { part: '3679.dat', colour: 4, position: { x: 100, y: -8, z: 0 } },
    ]);
    await expect.poll(() => run(page, () => ['3937.dat', '3938.dat', '3680.dat', '3679.dat'].every((p) => window.studbench.editor.connectors.get(p)?.length)), LOAD).toBe(true);
    const touch = await fingers(page);
    const turn = handle(page, 'turn');

    // the hinge top: a second tap on the same spot picks the next part there, until it is the top
    await selectByTap(page, touch, await at(page, { x: 0, y: -24, z: 0 }), [2]);
    await expect(turn).toHaveAttribute('data-turn', 'bend');
    await expect(turn).toHaveAttribute('aria-label', 'Bend the hinge 0°'); // the angle it shows is in its name too
    await expect(turn.locator('.icon')).toHaveAttribute('data-icon', 'spline');
    await expect(turn).toHaveAttribute('data-angle', '0');
    await expect(page.locator('#rotate-part')).toHaveAttribute('data-turn', 'bend'); // the build bar's Turn says it too
    await turn.tap();
    await expect.poll(() => run(page, () => window.studbench.editor.model.get(2).bend)).toBe(22.5);
    await expect(turn).toHaveAttribute('data-angle', '22.5');
    await expect(turn.locator('.handle-angle')).toHaveText('22.5°');

    // the turntable top: swivels by 15 degrees
    await page.locator('#touch-bar [data-action="done"]').tap();
    await selectByTap(page, touch, await at(page, { x: 100, y: -8, z: 0 }), [4]);
    await expect(turn).toHaveAttribute('data-turn', 'swivel');
    await expect(turn.locator('.icon')).toHaveAttribute('data-icon', 'iteration-cw');
    await turn.tap();
    await expect(turn).toHaveAttribute('data-angle', '15');
    await expect(turn).toHaveAttribute('title', /15°/);
    await axe(page);
  });
});

test.describe('handles with a mouse', () => {
  test.use({ viewport: { width: 1280, height: 800 }, hasTouch: true, isMobile: false });

  test('a click is one stud, a held button repeats, and leaving the button stops it', async ({ page }) => {
    test.setTimeout(90000);
    await start(page);
    await build(page, [A, B]);
    const touch = await fingers(page);
    await selectByTap(page, touch, await at(page, A.position), [1]); // the handles come with a selection made by touch
    const [dx, dz] = await dir(page, 'left');
    await handle(page, 'left').click();
    await expect.poll(() => part(page, 1)).toMatchObject({ x: dx * 20 + 0, z: 20 + dz * 20 });
    await handle(page, 'up').click();
    await expect.poll(async () => (await part(page, 1)).y).toBe(-48);
    // held: steps every moment; moving off the button stops it
    const box = await handle(page, 'up').boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await expect.poll(async () => (await part(page, 1)).y, LOAD).toBeLessThanOrEqual(-96);
    await page.mouse.move(box.x - 200, box.y + box.height / 2);
    const held = (await part(page, 1)).y;
    await frames(page, 10);
    await page.mouse.up();
    await frames(page, 4);
    expect((await part(page, 1)).y, 'no step after leaving the button').toBe(held);
    // a keyboard user reaches them too: Tab to an arrow, Enter
    await handle(page, 'down').focus();
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await part(page, 1)).y).toBe(held + 24);
  });
});
