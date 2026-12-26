// Building up and out without losing the view (#241), by real touch on a phone, a tablet and an open foldable,
// for grown-ups and in kids mode. A tower of 12 bricks, each pressed on the top of the last: the view follows
// with room above the top, so the ghost and the kids' sign stay in the view, and a lift always puts the part
// where the ghost showed green, also after a finger held still long enough to look through the top brick
// (there is nothing behind it that fits, so the green aim stays). A row of 2 x 4 bricks to the plate's edge
// needs no pan: the view follows with room for the next brick.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, ready, LOAD } from './fixtures.js';
import { FIXTURE_LIBRARY } from '../helpers/zip.js';
import { XRAY_MS } from '../../public/js/snap-feedback.js';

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
  await page.evaluate(() => document.getElementById('workspace').scrollIntoView({ block: 'center' }));
}

async function fingers(page) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  return { down: (p) => send('touchStart', [[p.x, p.y]]), up: () => send('touchEnd', []) };
}

const editor = (page, fn, arg) => page.evaluate(fn, arg);
const settled = (page) => expect.poll(() => editor(page, () => window.studbench.view.gliding), LOAD).toBe(false);
const at = (page, x, y, z) => editor(page, (p) => window.studbench.editor.screenPoint(p), { x, y, z });
const size = (page) => editor(page, () => window.studbench.editor.model.size);
const last = (page) => editor(page, () => window.studbench.editor.model.parts.at(-1).position);
const aimed = (page) => editor(page, () => {
  const { state } = window.studbench.editor;
  return state.ghost?.visible && state.result ? { ...state.result.position, valid: state.result.valid } : null;
});
/** True when a point (client px) is on the bare 3D view: on the screen and not under a bar or a button. */
const onView = (page, p) => page.evaluate((q) => q.x >= 0 && q.y >= 0 && q.x < innerWidth && q.y < innerHeight && document.elementFromPoint(q.x, q.y)?.id === 'scene', p);
/** The ghost's top corners and (kids) its sign lie inside the view. */
const ghostInView = (page) => editor(page, () => {
  const { editor: e } = window.studbench;
  const view = document.getElementById('scene').getBoundingClientRect();
  const r = e.state.result;
  const inside = (q) => q.x >= view.left - 1 && q.x <= view.right + 1 && q.y >= view.top - 1 && q.y <= view.bottom + 1;
  const corners = [-20, 20].flatMap((dx) => [-20, 20].map((dz) => e.screenPoint({ x: r.position.x + dx, y: r.position.y, z: r.position.z + dz })));
  const sign = [...document.querySelectorAll('.ghost-badge')].find((b) => b.checkVisibility?.());
  const s = sign?.getBoundingClientRect();
  return { ghost: corners.every(inside), sign: s ? s.top >= view.top - 1 && s.bottom <= view.bottom + 1 && s.left >= view.left - 1 && s.right <= view.right + 1 : null };
});

async function choose(page, part) {
  await editor(page, (p) => window.studbench.palette.pick(p), part);
  await expect.poll(() => editor(page, (p) => {
    const { state, sizes } = window.studbench.editor;
    return state.mode === 'placing' && !!state.ghost && state.spec.part === p && sizes.has(p);
  }, part), LOAD).toBe(true);
}

const SCREENS = [
  ['a phone', { width: 390, height: 844 }],
  ['a tablet', { width: 1180, height: 820 }],
  ['an open foldable', { width: 889, height: 560 }],
];

for (const [where, viewport] of SCREENS) {
  for (const kids of [false, true]) {
    test.describe(`by touch on ${where}${kids ? ', kids mode' : ''}`, () => {
      test.use({ viewport, hasTouch: true, isMobile: true });

      test('a tower of 12 bricks, each pressed on the top: ghost and sign in view, every green aim goes down (#241)', async ({ page }) => {
        test.setTimeout(180000);
        await start(page, { kids });
        const touch = await fingers(page);
        await choose(page, '3003.dat');
        for (let i = 0; i < 12; i += 1) {
          await settled(page);
          const finger = await at(page, 0, -24 * i, 0); // the top of the tower (the plate for the first)
          expect(await onView(page, finger), `brick ${i + 1}: the top is on the view`).toBe(true);
          await touch.down(finger);
          const want = { x: 0, y: -24 * (i + 1), z: 0 };
          await expect.poll(() => aimed(page)).toEqual({ ...want, valid: true });
          expect(await ghostInView(page), `brick ${i + 1}`).toEqual({ ghost: true, sign: kids ? true : null });
          // now and then a finger that stays still: it looks through the top brick, finds nothing behind it
          // that fits, and the green aim stays
          if (i % 4 === 3) {
            await page.evaluate((ms) => new Promise((done) => { setTimeout(done, ms); }), XRAY_MS + 400);
            expect(await aimed(page), `brick ${i + 1}, held`).toEqual({ ...want, valid: true });
          }
          await touch.up();
          await expect.poll(() => size(page), `brick ${i + 1} goes down`).toBe(i + 1);
          expect(await last(page)).toEqual(want);
        }
      });

      test('a row of 2 x 4 bricks to the plate\'s edge needs no pan: the view keeps room for the next one (#241)', async ({ page }) => {
        test.setTimeout(120000);
        await start(page, { kids });
        const touch = await fingers(page);
        await choose(page, '3001.dat');
        for (const [i, x] of [0, 80, 160, 240].entries()) {
          await settled(page);
          const finger = await at(page, x, 0, 0);
          expect(await onView(page, finger), `brick ${i + 1} at x ${x}: its spot is on the view`).toBe(true);
          await touch.down(finger);
          await expect.poll(() => aimed(page)).toEqual({ x, y: -24, z: 0, valid: true });
          await touch.up();
          await expect.poll(() => size(page)).toBe(i + 1);
        }
      });
    });
  }
}
