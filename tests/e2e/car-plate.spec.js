// A plate over two wheel holders (#239), by real touch on a phone, a tablet and an open foldable, for grown-ups
// and in kids mode. The touch re-check's car: two holders with a stud of plate between them, a turned 2 x 4 plate
// pressed over the middle. Over the gap the aim used to be red (the plate below is in the way) or, in kids mode,
// 3 studs beside the car; now it goes up onto both holders where the finger points. No aim is ever green inside a
// holder.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, ready, LOAD, drawn } from './fixtures.js';
import { FIXTURE_LIBRARY } from '../helpers/zip.js';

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
  return { down: (p) => send('touchStart', [[p.x, p.y]]), move: (p) => send('touchMove', [[p.x, p.y]]), up: () => send('touchEnd', []) };
}

const editor = (page, fn, arg) => page.evaluate(fn, arg);
const at = (page, x, y, z) => editor(page, (p) => window.studbench.editor.screenPoint(p), { x, y, z });
const size = (page) => editor(page, () => window.studbench.editor.model.size);
const last = (page) => editor(page, () => window.studbench.editor.model.parts.at(-1).position);
const onView = (page, p) => page.evaluate((q) => document.elementFromPoint(q.x, q.y)?.id === 'scene', p);
const aimed = (page) => editor(page, () => {
  const { state } = window.studbench.editor;
  return state.ghost?.visible && state.result ? { ...state.result.position, valid: state.result.valid } : null;
});
async function add(page, parts) {
  const n = await size(page);
  await editor(page, (list) => list.forEach((p) => window.studbench.editor.model.add(p)), parts);
  await expect.poll(() => drawn(page), LOAD).toBe(n + parts.length);
}

async function choose(page, part) {
  await editor(page, (p) => window.studbench.palette.pick(p), part);
  await expect.poll(() => editor(page, (p) => {
    const { state, sizes, connectors } = window.studbench.editor;
    return state.mode === 'placing' && !!state.ghost && state.spec.part === p && sizes.has(p) && connectors.has(p);
  }, part), LOAD).toBe(true);
}

const SCREENS = [
  ['a phone', { width: 390, height: 844 }],
  ['a tablet', { width: 1180, height: 820 }],
  ['an open foldable', { width: 889, height: 560 }],
];

/** True when two boxes ({ min, max }, LDraw) share volume. */
const overlap = (a, b) => ['x', 'y', 'z'].every((k) => a.min[k] < b.max[k] - 0.5 && b.min[k] < a.max[k] - 0.5);

for (const [where, viewport] of SCREENS) {
  for (const kids of [false, true]) {
    test.describe(`by touch on ${where}${kids ? ', kids mode' : ''}`, () => {
      test.use({ viewport, hasTouch: true, isMobile: true });

      test('a turned 2 x 4 plate pressed over the gap between two wheel holders goes on both; never inside a holder (#239)', async ({ page }) => {
        test.setTimeout(90000);
        await start(page, { kids });
        const touch = await fingers(page);
        await choose(page, '4600.dat');
        const h = await editor(page, () => window.studbench.editor.sizes.get('4600.dat').h);
        // the holders where the re-check's taps 3 studs apart ended: 1 stud of plate between them
        await add(page, [-40, 20].map((z) => ({ part: '4600.dat', colour: 0, position: { x: 0, y: -h, z } })));
        await choose(page, '3020.dat');
        await page.locator('#rotate-part').tap(); // across the car
        await expect.poll(() => editor(page, () => window.studbench.editor.state.rotation)).toBe(1);
        await editor(page, () => window.studbench.view.pauseFollow());
        const holders = [-40, 20].map((z) => ({ min: { x: -20, y: -h, z: z - 20 }, max: { x: 20, y: 0, z: z + 20 } }));
        const plateBox = (q) => ({ min: { x: q.x - 20, y: q.y, z: q.z - 40 }, max: { x: q.x + 20, y: q.y + 8, z: q.z + 40 } });
        // the finger over the gap in the middle: green on both holders' tops at the first press
        const middle = await at(page, 0, -h, -10);
        expect(await onView(page, middle)).toBe(true);
        await touch.down(middle);
        await expect.poll(() => aimed(page)).toMatchObject({ y: -h - 8, valid: true });
        const aim = await aimed(page);
        for (const holder of holders) {
          const top = { min: { ...holder.min, y: holder.min.y - 8 }, max: { ...holder.max, y: holder.min.y } };
          expect(overlap(plateBox(aim), top), `the plate lies on the holder at z ${holder.min.z + 20}`).toBe(true);
        }
        // slid along the car, over the holders and the gap: never green inside a holder, never far beside it
        const along = [];
        for (let z = -60; z <= 40; z += 10) {
          for (const y of [-h, 0]) {
            await touch.move(await at(page, 0, y, z));
            const a = await aimed(page);
            if (a?.valid) along.push(a);
          }
        }
        await touch.move(middle);
        for (const a of along) {
          for (const holder of holders) expect(overlap(plateBox(a), holder), `${JSON.stringify(a)} is not inside a holder`).toBe(false);
          expect(Math.abs(a.x), 'not beside the car').toBeLessThanOrEqual(20);
        }
        await expect.poll(() => aimed(page)).toMatchObject({ y: -h - 8, valid: true });
        await touch.up();
        await expect.poll(() => size(page)).toBe(3);
        expect(await last(page)).toMatchObject({ y: -h - 8 });
      });
    });
  }
}
