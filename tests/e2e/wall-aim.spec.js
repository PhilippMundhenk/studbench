// The first aim inside a wall (#236), by real touch on a phone, a tablet and an open foldable, for grown-ups and
// in kids mode. The touch re-check's wall: a ring three bricks high whose side gaps are filled last. The gap
// behind the front wall used to show first at a floating spot outside the wall, green, and a quick tap put 3 of
// 6 bricks there. Now the first aim, before any hold, is the gap the finger points at, and a quick tap puts the
// part there. A finger on the side of a lone tower's upper brick stacks on its top; where nothing holds the
// part next to a face and nothing else fits, the aim is red ("nothing holds it up there"), never green.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, ready, LOAD, drawn, frames } from './fixtures.js';
import { FIXTURE_LIBRARY } from '../helpers/zip.js';
import { XRAY_MS } from '../../public/js/snap-feedback.js';

const WALL_PARTS = join(import.meta.dirname, '../fixtures/ldraw-wall');

const KIDS = JSON.stringify({ active: 'p1', list: [{ id: 'main', name: 'Family', kids: false }, { id: 'p1', name: 'Mia', kids: true }] });

async function start(page, { kids = false } = {}) {
  if (kids) await page.addInitScript((k) => { if (!localStorage.getItem('studbench.profiles')) localStorage.setItem('studbench.profiles', k); }, KIDS);
  await page.route('**/ldraw/**', (route) => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname.replace(/^\/ldraw\//, ''));
    // the wall's 1 x 2 and 1 x 4 bricks come from their own folder, so the shared fixture library (and the
    // palette every other test sees) stays as it is
    for (const root of [FIXTURE_LIBRARY, WALL_PARTS]) {
      try {
        return route.fulfill({ status: 200, contentType: 'text/plain', body: readFileSync(join(root, path)) });
      } catch {
        // not in this folder
      }
    }
    return route.fulfill({ status: 404, body: 'Not found' });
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
const at = (page, x, y, z) => editor(page, (p) => window.studbench.editor.screenPoint(p), { x, y, z });
const size = (page) => editor(page, () => window.studbench.editor.model.size);
const last = (page) => editor(page, () => window.studbench.editor.model.parts.at(-1).position);
const onView = (page, p) => page.evaluate((q) => document.elementFromPoint(q.x, q.y)?.id === 'scene', p);
const aimed = (page) => editor(page, () => {
  const { state } = window.studbench.editor;
  return state.ghost?.visible && state.result ? { ...state.result.position, valid: state.result.valid } : null;
});
const seenThrough = (page) => editor(page, () => window.studbench.editor.state.press?.xray?.size ?? 0);
/** The view looks at an LDraw point and stays there (following the build: follow.spec.js, #219). */
const lookAt = (page, p) => editor(page, (q) => {
  const v = window.studbench.view;
  v.pauseFollow();
  const shift = new v.THREE.Vector3(q.x, -q.y, -q.z).sub(v.controls.target);
  v.controls.target.add(shift);
  v.camera.position.add(shift);
  v.controls.update();
}, p);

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

for (const [where, viewport] of SCREENS) {
  for (const kids of [false, true]) {
    test.describe(`by touch on ${where}${kids ? ', kids mode' : ''}`, () => {
      test.use({ viewport, hasTouch: true, isMobile: true });

      test('a wall three high: the first aim and a quick tap go into the gap behind the front wall (#236)', async ({ page }) => {
        test.setTimeout(120000);
        await start(page, { kids });
        const touch = await fingers(page);
        // the re-check's wall: 1 x 4 bricks front and back, three high; the turned 1 x 2 bricks fill the sides
        const walls = [];
        for (const y of [-24, -48, -72]) for (const z of [30, -30]) walls.push({ part: '3010.dat', colour: 4, position: { x: 0, y, z } });
        // the re-check's user built the walls by touch in the start view, which stayed: the same view here
        await editor(page, () => window.studbench.view.pauseFollow());
        const view = await editor(page, () => ({ camera: window.studbench.view.camera.position.toArray(), target: window.studbench.view.controls.target.toArray() }));
        await add(page, walls);
        await choose(page, '3004.dat');
        await page.locator('#rotate-part').tap(); // Turn: the 1 x 2 across, as the re-check's user did
        await expect.poll(() => editor(page, () => window.studbench.editor.state.rotation)).toBe(1);
        await frames(page, 4); // a resize before the first touch frames the model again: back to the start view
        await editor(page, (v) => {
          const { camera, controls } = window.studbench.view;
          controls.target.fromArray(v.target);
          camera.position.fromArray(v.camera);
          controls.update();
        }, view);
        for (const [level, y] of [-24, -48, -72].entries()) {
          for (const x of [-30, 30]) {
            const want = { x, y, z: 0 };
            const finger = await at(page, x, y + 24, 0); // the floor of the side gap, behind the front wall
            expect(await onView(page, finger), `level ${level}, x ${x}: the finger is on the view`).toBe(true);
            const n = await size(page);
            if (x < 0 && level < 2) {
              // press and look: the first aim, before any hold sees through, is the gap, green
              await touch.down(finger);
              await expect.poll(() => aimed(page), { timeout: XRAY_MS - 300 }).toEqual({ ...want, valid: true });
              expect(await seenThrough(page), 'no hold was needed').toBe(0);
              await touch.up();
            } else {
              // a quick tap, without looking
              await touch.down(finger);
              await touch.up();
            }
            await expect.poll(() => size(page)).toBe(n + 1);
            expect(await last(page), `level ${level}, x ${x}`).toEqual(want);
          }
        }
        // every gap filled on its level: nothing floats beside the wall
        expect(await editor(page, () => window.studbench.editor.model.parts.filter((p) => p.part === '3004.dat').map((p) => p.position.y).sort())).toEqual([-24, -24, -48, -48, -72, -72]);
      });

      test('the side of a tower: it stacks on the top; next to a middle brick it is red, never a green spot in the air (#236)', async ({ page }) => {
        test.setTimeout(90000);
        await start(page, { kids });
        const touch = await fingers(page);
        await add(page, [-24, -48, -72].map((y) => ({ part: '3003.dat', colour: 1, position: { x: 0, y, z: 0 } })));
        await choose(page, '3003.dat');
        await lookAt(page, { x: 0, y: -36, z: 0 });
        // the face of the middle brick that looks at the camera (LDraw -Z): beside it the part would float, on its
        // top is the brick above, the ground behind the tower is not closed off: red
        const middle = await at(page, 0, -36, -20);
        expect(await onView(page, middle)).toBe(true);
        await touch.down(middle);
        await expect.poll(() => aimed(page)).toMatchObject({ valid: false });
        await expect(page.locator('#ghost-status')).toContainText('nothing holds it up there');
        await touch.up();
        expect(await size(page)).toBe(3);
        // the top brick's face: it stacks on the tower
        const upper = await at(page, 0, -60, -20);
        expect(await onView(page, upper)).toBe(true);
        await touch.down(upper);
        await expect.poll(() => aimed(page)).toEqual({ x: 0, y: -96, z: 0, valid: true });
        await touch.up();
        await expect.poll(() => size(page)).toBe(4);
        expect(await last(page)).toEqual({ x: 0, y: -96, z: 0 });
        // the bottom brick's face: next to it on the plate, as before (#136)
        const lower = await at(page, 0, -12, -20);
        await touch.down(lower);
        await expect.poll(() => aimed(page)).toEqual({ x: 0, y: -24, z: -40, valid: true });
        await touch.up();
        await expect.poll(() => size(page)).toBe(5);
      });
    });
  }
}
