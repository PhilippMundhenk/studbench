// Touch editing (#132): the whole journey by real touch events (no mouse, no keyboard) on a phone, a
// tablet and an open foldable (both sizes), for grown-ups and in kids mode: add a part, place three,
// Done, tap to select, turn, move by drag, copy, delete one, select two with "Select more" (kids: no
// Copy, a long press for the second part, #138), delete
// both, undo. Also: a tap on empty space with nothing selected does nothing harmful, a camera drag
// never moves a part, long-press, the box by touch, the hit tolerance, Paint, the palette's active
// tile, the vibration setting and the bars' sizes. #136: a tap places at the finger (stacking on a
// top, next to a side), a wobble moves nothing, two fingers pan, a double-tap zooms to a part, and the
// framing keeps a 1 × 1 plate at 32 px or more. #211: while placing one finger only aims (it never
// turns the view); the view's turn knob turns it.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, atLeast, ready, axe, LOAD, drawn, frames } from './fixtures.js';
import { FIXTURE_LIBRARY } from '../helpers/zip.js';
import { DOUBLE_TAP_MS, SWIPE_REST_MS } from '../../public/js/touch.js';

const KIDS = JSON.stringify({ active: 'p1', list: [{ id: 'main', name: 'Family', kids: false }, { id: 'p1', name: 'Mia', kids: true }] });

async function start(page, { kids = false } = {}) {
  // a vibration the test can see (navigator.vibrate is there on Android only)
  await page.addInitScript(() => {
    // every click anywhere: a tap on the view must not also click a button that appears under the finger
    window.clicks = 0;
    document.addEventListener('click', () => { window.clicks += 1; }, true);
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

const showView = (page) => page.evaluate(() => document.getElementById('workspace').scrollIntoView({ block: 'center' }));

// real touch events through the browser
async function fingers(page) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  return {
    page,
    down: (p) => send('touchStart', p),
    move: (p) => send('touchMove', p),
    up: () => send('touchEnd', []),
    async tap(x, y) { await send('touchStart', [[x, y]]); await send('touchEnd', []); },
    async drag(from, to, steps = 6) {
      await send('touchStart', [[from.x, from.y]]);
      for (let i = 1; i <= steps; i += 1) await send('touchMove', [[from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps]]);
      await send('touchEnd', []);
    },
  };
}

const editor = (page, fn, arg) => page.evaluate(fn, arg);
// a point on the screen once the view is still: after a part went down or moved it may follow the build (#219)
const at = (page, x, y, z) => editor(page, async (p) => {
  while (window.studbench.view.gliding) await new Promise((done) => { requestAnimationFrame(done); });
  return window.studbench.editor.screenPoint(p);
}, { x, y, z });
const size = (page) => editor(page, () => window.studbench.editor.model.size);
const mode = (page) => editor(page, () => window.studbench.editor.state.mode);
const selection = (page) => editor(page, () => [...window.studbench.editor.state.selection].sort((a, b) => a - b));
const parts = (page) => editor(page, () => window.studbench.editor.model.parts.map((p) => ({ id: p.id, ...p.position, rotation: p.rotation, colour: p.colour })));
const bar = (page) => page.locator('#touch-bar');
const barButton = (page, action) => page.locator(`#touch-bar [data-action="${action}"]`);
const azimuth = (page) => editor(page, () => window.studbench.view.controls.getAzimuthalAngle());
/** The middle of a part's top on the screen. */
async function partAt(page, id) {
  const p = await editor(page, (i) => window.studbench.editor.model.get(i).position, id);
  return at(page, p.x, p.y, p.z);
}

const target = (page) => editor(page, () => window.studbench.view.controls.target.toArray().map((n) => Math.round(n)));
const distance = (page) => editor(page, () => window.studbench.view.camera.position.distanceTo(window.studbench.view.controls.target));
/** How big a 1 × 1 plate standing at p's place (LDraw { x, z }) is on the screen: the larger side of its box, in px. */
async function platePx(page, p) {
  const corners = [];
  for (const dx of [-10, 10]) for (const y of [-8, 0]) for (const dz of [-10, 10]) corners.push(await at(page, p.x + dx, y, p.z + dz));
  const xs = corners.map((c) => c.x);
  const ys = corners.map((c) => c.y);
  return Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
}

/** A finger that comes down, wobbles by up to 4 px and lifts again. */
async function wobble(touch, p) {
  expect(await onView(touch.page, p), `nothing covers the view at ${Math.round(p.x)}, ${Math.round(p.y)}`).toBe(true);
  // one quick tap that wanders a little, as a finger does: the events go out together, so a slow
  // runner (one frame per touchmove) does not stretch it past LONG_PRESS_MS into a long press
  // (sent in the order the calls are made: down first, then the moves, then up)
  const sent = [touch.down([[p.x, p.y]])];
  for (const [dx, dy] of [[3, 2], [-2, 3], [4, 0], [1, -3]]) sent.push(touch.move([[p.x + dx, p.y + dy]]));
  sent.push(touch.up());
  await Promise.all(sent);
}

/** Waits (in page time) past DOUBLE_TAP_MS, so the next tap is a tap of its own and not the second of a double-tap. */
const pastDoubleTap = (page) => page.evaluate((ms) => new Promise((done) => { setTimeout(done, ms); }), DOUBLE_TAP_MS + 100);

// a tap right after scripted fingers may be swallowed (double-tap detection): tap again until it worked
async function tapUntil(button, read, wanted) {
  await expect(async () => {
    if (JSON.stringify(await read()) !== JSON.stringify(wanted)) await button.tap();
    expect(await read()).toEqual(wanted);
  }).toPass({ timeout: 15000 });
}

/** Opens the bar's "…" when `action` waits behind it (the moves come first when the handles have no room, #237). */
async function shown(page, action) {
  await frames(page, 2);
  if (!(await barButton(page, action).isVisible()) && await barButton(page, 'extra').isVisible()) await barButton(page, 'extra').tap();
  await expect(barButton(page, action)).toBeVisible();
}

/** True when a finger at `point` lands on the 3D view itself, not on a button over it. */
const onView = (page, point) => page.evaluate((p) => document.elementFromPoint(p.x, p.y)?.id === 'scene', point);

/**
 * A point on part `id` a finger can reach: on a phone the handles next to the selection (#212) may
 * cover some of a neighbour, as a user would, take it where it shows.
 */
async function freeOn(page, id, { strict = false } = {}) {
  const p = await editor(page, (i) => window.studbench.editor.model.get(i).position, id);
  for (const [dx, dy, dz] of [[0, 0, 0], [0, 12, 0], [-10, 0, 0], [10, 0, 0], [0, 0, -10], [0, 0, 10], [0, 12, -10], [0, 12, 10], [-10, 12, 0], [10, 12, 0]]) {
    const q = await at(page, p.x + dx, p.y + dy, p.z + dz);
    if (await onView(page, q) && await editor(page, (r) => window.studbench.editor.pickPart(r.x, r.y), q) === id) return q;
  }
  return strict ? null : at(page, p.x, p.y, p.z);
}

/** Taps a point of the view until `read` gives `wanted`. */
async function tapViewUntil(touch, point, read, wanted) {
  expect(await onView(touch.page, point), `nothing covers the view at ${Math.round(point.x)}, ${Math.round(point.y)}`).toBe(true);
  await expect(async () => {
    if (JSON.stringify(await read()) !== JSON.stringify(wanted)) await touch.tap(point.x, point.y);
    expect(await read()).toEqual(wanted);
  }).toPass({ timeout: 15000 });
}

async function choosePart(page, kids) {
  if (kids) await page.locator('.group-tile[data-group="favourites"]').tap();
  const tile = page.locator('.part-tile[data-part="3001.dat"]').first();
  await tile.tap();
  await expect.poll(() => editor(page, () => {
    const { state } = window.studbench.editor;
    return state.mode === 'placing' && state.ghost ? state.spec.part : '';
  }), LOAD).toBe('3001.dat');
  return tile;
}

/** Every visible button of the bar is big enough (kids: 56 px and icons only). */
async function bigEnough(page, kids) {
  for (const b of await page.locator('#touch-bar .touch-button:visible, #place-done:visible').all()) {
    const box = await b.boundingBox();
    atLeast(Math.min(box.width, box.height), kids ? 56 : 48, await b.getAttribute('aria-label'));
    const label = await b.locator('.touch-label').boundingBox();
    if (kids) expect(label === null || label.width <= 1, 'kids mode: no words').toBe(true);
  }
}

/** Every visible button of the bars is the topmost thing at its centre and inside the screen. */
async function barFree(page, what) {
  const problems = await page.evaluate(() => [...document.querySelectorAll('#touch-bar .touch-button, #place-done')]
    .filter((b) => b.checkVisibility())
    .map((b) => {
      const r = b.getBoundingClientRect();
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (r.left < 0 || r.right > document.documentElement.clientWidth) return `${b.dataset.action} is cut off`;
      return top && (top === b || b.contains(top)) ? '' : `${b.dataset.action} is covered by ${top?.id || top?.className || top?.tagName}`;
    }).filter(Boolean));
  expect(problems, what).toEqual([]);
}

/** A point of the view far from the parts (bottom left, above the build buttons that float over the view in the compact page, #131), on the screen. */
async function emptyPoint(page) {
  const view = await page.locator('#scene').boundingBox();
  const { height } = page.viewportSize();
  const x = view.x + 30;
  let y = Math.min(view.y + view.height, height) - 30;
  while (y > view.y + 30 && !(await onView(page, { x, y }))) y -= 10;
  return { x, y };
}

const SCREENS = [
  ['a phone', { width: 390, height: 844 }],
  ['a tablet', { width: 820, height: 1180 }],
  ['an open foldable (landscape)', { width: 889, height: 560 }],
  ['an open foldable (square)', { width: 884, height: 904 }],
];

for (const [where, viewport] of SCREENS) {
  for (const kids of [false, true]) {
    test.describe(`by touch on ${where}${kids ? ', kids mode' : ''}`, () => {
      test.use({ viewport, hasTouch: true, isMobile: viewport.width < 800 });

      test('the whole journey: place three, Done, select, turn, move, copy, delete, select more, delete two, undo', async ({ page }) => {
        test.setTimeout(90000);
        await start(page, { kids });
        const touch = await fingers(page);

        // add a part: the palette tile starts placing; the Done button shows the mode
        await choosePart(page, kids);
        await expect(page.locator('#place-done')).toBeVisible();
        await expect(page.locator('#workspace')).toHaveAttribute('data-edit-mode', 'placing');
        await expect(page.locator(kids ? '#place-done .kids-icon' : '#place-done .adult-icon')).toBeVisible();
        await showView(page);
        await bigEnough(page, kids);

        // place three: one tap, one part, right where the finger is (#136)
        for (const [i, [x, z]] of [[-60, 0], [60, 0], [0, -60]].entries()) { // the third in front, so nothing hides its spot
          await tapViewUntil(touch, await at(page, x, 0, z), () => size(page), i + 1);
          expect(await mode(page), 'still placing: the ghost waits for the next tap').toBe('placing');
          expect((await parts(page))[i]).toMatchObject({ x, y: -24, z });
        }
        expect(await editor(page, () => window.buzzes)).toBeGreaterThanOrEqual(3);

        // Done ends placing
        await tapUntil(page.locator('#place-done'), () => mode(page), 'idle');
        await expect(page.locator('#place-done')).toBeHidden();
        await expect(page.locator('#workspace')).toHaveAttribute('data-edit-mode', 'idle');
        expect(await size(page)).toBe(3);
        const [a, b, c] = (await parts(page)).map((p) => p.id);

        // Reset view frames the model (not the plate), and a stud stays big enough to aim at on every screen
        const framedAt = await target(page);
        await expect(async () => {
          if (JSON.stringify(await target(page)) === JSON.stringify(framedAt)) await page.locator('#reset-view').tap();
          expect(await target(page)).not.toEqual(framedAt);
        }).toPass({ timeout: 15000 });
        for (const p of await parts(page)) expect(await platePx(page, p)).toBeGreaterThanOrEqual(32);

        // a tap on empty space with nothing selected does nothing harmful
        const empty = await emptyPoint(page);
        await touch.tap(empty.x, empty.y);
        expect(await size(page)).toBe(3);
        expect(await selection(page)).toEqual([]);
        expect(await mode(page)).toBe('idle');
        await expect(bar(page)).toBeHidden();

        // tap to select: the context bar comes next to the part
        const clicks = await editor(page, () => window.clicks);
        await tapViewUntil(touch, await partAt(page, a), () => selection(page), [a]);
        expect(await editor(page, () => window.clicks), 'a tap on the view clicks nothing').toBe(clicks);
        await expect(bar(page)).toBeVisible();
        // Turn is on the handles next to the part (#212); the bar has it only when there is no room for them
        const turnHandle = page.locator('#handles [data-handle="turn"]');
        await expect.poll(async () => (await turnHandle.isVisible()) !== (await barButton(page, 'rotate').isVisible()), 'Turn shows once, on the handles or in the bar').toBe(true);
        await bigEnough(page, kids);
        await barFree(page, 'context bar');
        await axe(page);

        // turn
        await tapUntil((await turnHandle.isVisible()) ? turnHandle : barButton(page, 'rotate'), async () => (await parts(page)).find((p) => p.id === a).rotation, 1);

        // a camera drag never moves a part: a finger on an unselected part (and on empty space) turns the view
        const before = await parts(page);
        const turned = await azimuth(page);
        // on an unselected part (b, or c where the handles cover b)
        const onB = (await freeOn(page, b, { strict: true })) ?? (await freeOn(page, c, { strict: true }));
        expect(onB, 'an unselected part a finger can reach').not.toBeNull();
        await touch.drag(onB, { x: onB.x + 40, y: onB.y });
        await expect.poll(() => azimuth(page)).not.toBeCloseTo(turned, 2);
        const corner = await emptyPoint(page);
        await touch.drag(corner, { x: corner.x + 30, y: corner.y });
        expect(await parts(page)).toEqual(before);
        expect(await selection(page), 'a drag selects nothing').toEqual([a]);

        // move by drag: only a selected part moves under a finger
        // back to the framed view, then a free spot a finger really travels to (well past the 10 px slop)
        await expect(async () => {
          if (Math.abs((await azimuth(page)) - turned) > 0.01) await page.locator('#reset-view').tap();
          expect(Math.abs((await azimuth(page)) - turned)).toBeLessThan(0.01);
        }).toPass({ timeout: 15000 });
        // the part keeps the grab offset (#136): the finger takes it at its top, and its foot lands where
        // the finger's offset puts it, so the finger ends at the spot minus (foot - top) on the screen
        const was = (await parts(page)).find((p) => p.id === a);
        const from = await partAt(page, a);
        const foot = await at(page, was.x, 0, was.z);
        expect(await editor(page, (q) => window.studbench.editor.pickPart(q.x, q.y), from)).toBe(a);
        let spot = null;
        for (const [x, z] of [[-100, 60], [-100, -60], [-120, 0], [-140, 60], [-60, 60]]) { // (the handles, #212, may cover some)
          const p = await at(page, x, 0, z);
          const end = { x: p.x - (foot.x - from.x), y: p.y - (foot.y - from.y) };
          if (Math.hypot(end.x - from.x, end.y - from.y) >= 40 && await onView(page, end)) { spot = { x, z, p: end }; break; }
        }
        expect(spot, 'a free spot at least 40 px away on the screen').not.toBe(null);
        await touch.drag(from, spot.p, 10);
        await expect.poll(async () => { const q = (await parts(page)).find((p) => p.id === a); return [q.x, q.z]; }).toEqual([spot.x, spot.z]);
        await expect(bar(page)).toBeVisible();

        // copy: a copy next to it, selected; kids have no Copy and no Select more (#138)
        let count = 3;
        if (kids) {
          await expect(barButton(page, 'copy')).toBeHidden();
          await expect(barButton(page, 'more')).toBeHidden();
        } else {
          await tapUntil(barButton(page, 'copy'), () => size(page), 4);
          const copy = (await selection(page))[0];
          expect(copy).not.toBe(a);
          count = 4;
        }

        // delete one: the floating Undo stays where the finger is
        await tapUntil(barButton(page, 'remove'), () => size(page), count - 1);
        await expect(bar(page)).toHaveAttribute('data-show', 'undo');
        await expect(barButton(page, 'undo')).toBeVisible();

        // select two with Select more (kids: a long press adds the second part); the view may have followed
        // the moved part (#219) so far that b is off the screen: Reset view brings the model back (#237)
        if (!(await onView(page, await partAt(page, b)))) await page.locator('#reset-view').tap();
        await tapViewUntil(touch, await freeOn(page, b), () => selection(page), [b]);
        if (kids) {
          const second = await freeOn(page, c);
          await touch.down([[second.x, second.y]]);
          await expect.poll(() => selection(page)).toEqual([b, c]);
          await touch.up();
        } else {
          await shown(page, 'more');
          await tapUntil(barButton(page, 'more'), () => barButton(page, 'more').getAttribute('aria-pressed'), 'true');
          await tapViewUntil(touch, await freeOn(page, c), () => selection(page), [b, c]);
        }

        // delete both, then undo brings them back
        await shown(page, 'remove');
        await tapUntil(barButton(page, 'remove'), () => size(page), count - 3);
        await expect(barButton(page, 'undo')).toBeVisible();
        await barFree(page, 'floating undo');
        await tapUntil(barButton(page, 'undo'), () => size(page), count - 1);
        await expect(bar(page)).toBeHidden();
      });

      test('placing and the camera by touch (#136, #211): at the finger, stack, side, wobble, one finger only aims, the knob turns, pan, double-tap, framing', async ({ page }) => {
        test.setTimeout(90000);
        await start(page, { kids });
        const touch = await fingers(page);
        await showView(page);
        // framing on start: a 1 × 1 plate in the middle of the plate is big enough for a finger
        expect(await platePx(page, { x: 0, z: 0 })).toBeGreaterThanOrEqual(32);

        // a tap places at the finger (within half a stud), also when the finger wobbles a little
        await choosePart(page, kids);
        await showView(page);
        await wobble(touch, await at(page, 30, 0, 50));
        await expect.poll(() => size(page)).toBe(1);
        const [first] = await parts(page);
        expect(Math.abs(first.x - 30)).toBeLessThanOrEqual(10);
        expect(Math.abs(first.z - 50)).toBeLessThanOrEqual(10);
        expect(first.y).toBe(-24);

        // a tap on its top stacks on it
        await tapViewUntil(touch, await at(page, first.x, -24, first.z), () => size(page), 2);
        expect((await parts(page))[1]).toMatchObject({ x: first.x, y: -48, z: first.z });

        // a tap on the side that faces the camera (LDraw -Z) puts the part right next to that face
        await tapViewUntil(touch, await at(page, first.x, -12, first.z - 20), () => size(page), 3);
        const third = (await parts(page))[2];
        expect(third).toMatchObject({ x: first.x, y: -24, z: first.z - 40 });

        // one finger dragged while placing only aims (#211): the view stays, the ghost follows and
        // lifting puts a part where it ended (taken back with Undo)
        const turned = await azimuth(page);
        const aimFrom = await at(page, -100, 0, 100);
        const aimTo = await at(page, -140, 0, 120);
        expect(await onView(page, aimFrom) && await onView(page, aimTo)).toBe(true);
        // the finger rests on the spot before it lifts, as one that aims does (a quick swipe places nothing, #240)
        await touch.down([[aimFrom.x, aimFrom.y]]);
        for (let i = 1; i <= 6; i += 1) await touch.move([[aimFrom.x + ((aimTo.x - aimFrom.x) * i) / 6, aimFrom.y + ((aimTo.y - aimFrom.y) * i) / 6]]);
        await page.evaluate((ms) => new Promise((done) => { setTimeout(done, ms); }), SWIPE_REST_MS + 50);
        await touch.up();
        await expect.poll(() => size(page)).toBe(4);
        expect(await azimuth(page)).toBeCloseTo(turned, 9);
        expect(await mode(page)).toBe('placing');
        await tapUntil(page.locator('#undo'), () => size(page), 3);
        // the view's knob turns the view while placing, and places nothing
        const knob = await page.locator('#turn-view').boundingBox();
        atLeast(Math.min(knob.width, knob.height), kids ? 56 : 48, 'the turn knob');
        await touch.drag({ x: knob.x + knob.width / 2, y: knob.y + knob.height / 2 }, { x: knob.x + knob.width / 2 - 80, y: knob.y + knob.height / 2 });
        await expect.poll(() => azimuth(page)).not.toBeCloseTo(turned, 2);
        expect(await size(page)).toBe(3);
        expect(await mode(page)).toBe('placing');
        await tapUntil(page.locator('#place-done'), () => mode(page), 'idle');

        // a wobble on a part (unselected, then selected) moves nothing and makes no undo step; where the
        // handles of the part selected after Done (#212) cover it, Done in its bar first, as a user would
        if (!(await freeOn(page, third.id, { strict: true })) && await barButton(page, 'done').isVisible()) {
          await tapUntil(barButton(page, 'done'), () => selection(page), []);
        }
        const before = await parts(page);
        const steps = await editor(page, () => window.studbench.history.size);
        for (let i = 0; i < 2; i += 1) {
          await pastDoubleTap(page); // two wobbles, not a double-tap (that zooms, tested below)
          await wobble(touch, await freeOn(page, third.id)); // where the selection's handles (#212) leave it free
          await expect.poll(() => selection(page)).toEqual([third.id]);
          expect(await parts(page)).toEqual(before);
          expect(await editor(page, () => window.studbench.history.size)).toBe(steps);
          expect(await mode(page)).toBe('idle');
        }

        // two fingers moving together pan: the point the view turns around moves, the angle and distance stay
        const view = await page.locator('#scene').boundingBox();
        const { height } = page.viewportSize();
        // the fingers go where the view is free, as a user's would: on a short screen the selection's
        // context bar can cover the middle of the view, so look up and down from the middle
        const top = Math.max(view.y, 0) + 20;
        const bottom = Math.min(view.y + view.height, height) - 50;
        const middle = { x: view.x + view.width / 2, y: (top + bottom) / 2 };
        const fingersAt = (y) => [{ x: middle.x - 50, y }, { x: middle.x + 50, y }, { x: middle.x - 10, y: y + 30 }, { x: middle.x + 90, y: y + 30 }];
        const free = async (y) => (await Promise.all(fingersAt(y).map((q) => onView(page, q)))).every(Boolean);
        let freeY = null;
        for (let d = 0; freeY === null && d <= (bottom - top) / 2; d += 10) {
          for (const y of [middle.y - d, middle.y + d]) if (freeY === null && y >= top && y <= bottom && await free(y)) freeY = y;
        }
        expect(freeY, 'a free place on the view for two fingers').not.toBeNull();
        const [pa, pb] = fingersAt(freeY);
        const [t0, a0, d0] = [await target(page), await azimuth(page), await distance(page)];
        await touch.down([[pa.x, pa.y], [pb.x, pb.y]]);
        for (let i = 1; i <= 6; i += 1) await touch.move([[pa.x + (40 * i) / 6, pa.y + (30 * i) / 6], [pb.x + (40 * i) / 6, pb.y + (30 * i) / 6]]);
        await touch.up();
        await expect.poll(() => target(page)).not.toEqual(t0);
        expect(await azimuth(page)).toBeCloseTo(a0, 2);
        expect(Math.abs((await distance(page)) - d0)).toBeLessThan(1);
        expect(await parts(page)).toEqual(before);

        // a double-tap on a part zooms to it
        const far = await distance(page);
        const p = await partAt(page, third.id);
        expect(await onView(page, p)).toBe(true);
        await expect(async () => {
          if ((await distance(page)) >= far * 0.7) {
            await touch.tap(p.x, p.y);
            await touch.tap(p.x, p.y);
          }
          expect(await distance(page)).toBeLessThan(far * 0.7);
        }).toPass({ timeout: 15000 });
        expect(await parts(page)).toEqual(before);

        // Reset view frames the model with a minimum zoom: a 1 × 1 plate at each part is 32 px or more
        const zoomed = await target(page);
        await expect(async () => {
          if (JSON.stringify(await target(page)) === JSON.stringify(zoomed)) await page.locator('#reset-view').tap();
          expect(await target(page)).not.toEqual(zoomed);
        }).toPass({ timeout: 15000 });
        for (const q of await parts(page)) expect(await platePx(page, q)).toBeGreaterThanOrEqual(32);
      });
    });
  }
}

test.describe('touch details on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  // three 2 × 2 bricks in a row, small enough that the touch framing (#136) shows them all on a phone
  const XS = [-60, 0, 60];
  async function three(page) {
    await editor(page, (xs) => {
      for (const x of xs) window.studbench.editor.model.add({ part: '3003.dat', colour: 4, position: { x, y: -24, z: 0 } });
    }, XS);
    await expect.poll(() => drawn(page), LOAD).toBe(3);
    await showView(page);
  }

  test('long-press adds a part and turns on Select more; with it on, a finger on empty space draws a box', async ({ page }) => {
    await start(page);
    await three(page);
    const touch = await fingers(page);
    await tapViewUntil(touch, await partAt(page, 1), () => selection(page), [1]);
    const two = await partAt(page, 2);
    await touch.down([[two.x, two.y]]);
    await expect.poll(() => selection(page)).toEqual([1, 2]);
    await touch.up();
    await expect(barButton(page, 'more')).toHaveAttribute('aria-pressed', 'true');
    // with Select more on, a tap takes a part away again
    await tapViewUntil(touch, await partAt(page, 1), () => selection(page), [2]);
    // the box: from an empty corner across all three parts
    // the box: around the middles of the three parts, from a corner that is empty and not under the bar
    const middles = await Promise.all(XS.map((x) => at(page, x, -12, 0)));
    const xs = middles.map((m) => m.x);
    const ys = middles.map((m) => m.y);
    const rect = { left: Math.min(...xs) - 70, right: Math.max(...xs) + 70, top: Math.min(...ys) - 70, bottom: Math.max(...ys) + 70 };
    const corners = [[rect.left, rect.bottom, rect.right, rect.top], [rect.right, rect.bottom, rect.left, rect.top], [rect.left, rect.top, rect.right, rect.bottom], [rect.right, rect.top, rect.left, rect.bottom]];
    let corner = null;
    let end = null;
    for (const [x, y, ex, ey] of corners) {
      const free = (await onView(page, { x, y })) && (await editor(page, (p) => window.studbench.editor.pickPart(p.x, p.y), { x, y })) === null;
      if (free) { corner = { x, y }; end = { x: ex, y: ey }; break; }
    }
    expect(corner, 'an empty corner around the parts').not.toBe(null);
    await touch.down([[corner.x, corner.y]]);
    await touch.move([[corner.x + 20, corner.y - 20]]);
    await expect(page.locator('.select-box')).toBeVisible();
    await touch.move([[end.x, end.y]]);
    await touch.up();
    await expect.poll(() => selection(page)).toEqual([1, 2, 3]);
    await expect(page.locator('.select-box')).toBeHidden();
    // Done: nothing selected, Select more off
    await tapUntil(barButton(page, 'done'), () => selection(page), []);
    await expect(bar(page)).toBeHidden();
    expect(await editor(page, () => window.studbench.editor.state.more)).toBe(false);
  });

  test('a tap just beside a small part still selects it; a tap on empty space clears the selection', async ({ page }) => {
    await start(page);
    await editor(page, () => window.studbench.editor.model.add({ part: '3023.dat', colour: 4, position: { x: 0, y: -8, z: 0 } }));
    await expect.poll(() => drawn(page), LOAD).toBe(1);
    await showView(page);
    const touch = await fingers(page);
    const rect = await editor(page, () => {
      const { editor: e, view } = window.studbench;
      const box = new view.THREE.Box3().setFromObject(e.objects.get(1));
      const r = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
      for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
        const s = e.screenPoint({ x, y: -y, z: -z }); // three → LDraw (coords.js flips y and z)
        r.left = Math.min(r.left, s.x); r.right = Math.max(r.right, s.x); r.top = Math.min(r.top, s.y); r.bottom = Math.max(r.bottom, s.y);
      }
      return r;
    });
    const beside = { x: rect.right + 14, y: (rect.top + rect.bottom) / 2 };
    expect(await editor(page, (p) => window.studbench.editor.pickPart(p.x, p.y), beside)).toBe(1);
    expect(await editor(page, (p) => window.studbench.editor.pickPart(p.x + 60, p.y), beside)).toBe(null);
    await tapViewUntil(touch, beside, () => selection(page), [1]);
    await tapViewUntil(touch, { x: beside.x + 80, y: beside.y }, () => selection(page), []);
  });

  test('Paint colours the selection in the colour picked at the bar as one step; the active tile stops placing', async ({ page }) => {
    await start(page);
    await three(page);
    const touch = await fingers(page);
    await tapViewUntil(touch, await partAt(page, 2), () => selection(page), [2]);
    await showView(page);
    // Paint opens the picker at the bar (#152); the palette's colour plays no part
    await tapUntil(barButton(page, 'paint'), () => page.locator('#paint-picker').isVisible(), true);
    await tapUntil(page.locator('#paint-picker [data-colour="1"]'), async () => (await parts(page)).find((p) => p.id === 2).colour, 1);
    await expect(page.locator('#edit-status')).toContainText('Painted');
    await tapUntil(page.locator('#undo'), async () => (await parts(page)).find((p) => p.id === 2).colour, 4);
    // tapping the tile of the part being placed again stops placing
    const tile = await choosePart(page, false);
    await tapUntil(tile, () => mode(page), 'idle');
    await expect(page.locator('#place-done')).toBeHidden();
  });

  test('the vibration can be switched off in the menu; a second finger cancels a press', async ({ page }) => {
    await start(page);
    await three(page);
    const touch = await fingers(page);
    await tapViewUntil(touch, await partAt(page, 1), () => selection(page), [1]);
    expect(await editor(page, () => window.buzzes)).toBeGreaterThan(0);
    await page.locator('.menu summary').tap();
    await page.locator('#haptics').tap();
    await expect(page.locator('#haptics')).not.toBeChecked();
    expect(await editor(page, () => localStorage.getItem('studbench.haptics'))).toBe('off');
    await page.locator('#menu-close').tap();
    await showView(page);
    const buzzed = await editor(page, () => window.buzzes);
    await tapViewUntil(touch, await partAt(page, 3), () => selection(page), [3]);
    expect(await editor(page, () => window.buzzes)).toBe(buzzed);
    // a second finger on a selected part: the press ends, nothing moves, the camera may zoom
    const before = await parts(page);
    const p = await partAt(page, 3);
    await touch.down([[p.x, p.y]]);
    await touch.down([[p.x, p.y], [p.x + 80, p.y]]);
    await touch.move([[p.x - 20, p.y], [p.x + 100, p.y]]);
    await touch.up();
    expect(await mode(page)).toBe('idle');
    expect(await parts(page)).toEqual(before);
    expect(await editor(page, () => window.studbench.editor.state.press)).toBe(null);
  });
});
