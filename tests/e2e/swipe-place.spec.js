// A one-finger swipe while placing (#240), by real touch on a phone, a tablet and an open foldable, for grown-ups
// and in kids mode. One finger only aims and places (#211); a quick swipe across the view, the old way to turn it,
// used to put a part down at the far edge of the plate. Now a stroke that lifts on the move, far from where it
// came down, places nothing and the turn button pulses; a finger that slides, rests and lifts still places.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, ready, LOAD } from './fixtures.js';
import { FIXTURE_LIBRARY } from '../helpers/zip.js';
import { SWIPE_REST_MS } from '../../public/js/touch.js';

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
const settled = (page) => expect.poll(() => editor(page, () => window.studbench.view.gliding), LOAD).toBe(false);
const at = (page, x, y, z) => editor(page, (p) => window.studbench.editor.screenPoint(p), { x, y, z });
const size = (page) => editor(page, () => window.studbench.editor.model.size);

async function choose(page, part) {
  await editor(page, (p) => window.studbench.palette.pick(p), part);
  await expect.poll(() => editor(page, (p) => {
    const { state, sizes } = window.studbench.editor;
    return state.mode === 'placing' && !!state.ghost && state.spec.part === p && sizes.has(p);
  }, part), LOAD).toBe(true);
}
const onView = (page, p) => page.evaluate((q) => document.elementFromPoint(q.x, q.y)?.id === 'scene', p);
const azimuth = (page) => editor(page, () => window.studbench.view.controls.getAzimuthalAngle());
const rest = (page) => page.evaluate((ms) => new Promise((done) => { setTimeout(done, ms); }), SWIPE_REST_MS + 50);

const SCREENS = [
  ['a phone', { width: 390, height: 844 }],
  ['a tablet', { width: 1180, height: 820 }],
  ['an open foldable', { width: 889, height: 560 }],
];

for (const [where, viewport] of SCREENS) {
  for (const kids of [false, true]) {
    test.describe(`by touch on ${where}${kids ? ', kids mode' : ''}`, () => {
      test.use({ viewport, hasTouch: true, isMobile: true });

      test('a quick one-finger swipe across the view while placing puts nothing down; the turn button pulses (#240)', async ({ page }) => {
        test.setTimeout(90000);
        await start(page, { kids });
        const touch = await fingers(page);
        await editor(page, () => window.studbench.editor.model.add({ part: '3001.dat', colour: 4, position: { x: 0, y: -24, z: 0 } }));
        await choose(page, '3003.dat');
        await settled(page);
        const before = await azimuth(page);
        // the re-check's swipe: from 30 % to 70 % of the view's width at 30 % of its height, lifted on the move
        const v = await page.locator('#scene').boundingBox();
        const top = Math.max(v.y, 0);
        const y = top + (Math.min(v.y + v.height, viewport.height) - top) * 0.3;
        const from = { x: v.x + v.width * 0.3, y };
        await touch.down(from);
        for (let i = 1; i <= 12; i += 1) await touch.move({ x: from.x + (v.width * 0.4 * i) / 12, y });
        // lifted as soon as the app has seen the finger at the end of its stroke (still on the move)
        await page.waitForFunction((end) => (window.studbench.editor.state.press?.at?.x ?? 0) >= end - 2, from.x + v.width * 0.4, { polling: 'raf' });
        await touch.up();
        await expect.poll(() => editor(page, () => window.studbench.editor.state.press)).toBe(null);
        expect(await size(page), 'nothing went down').toBe(1);
        expect(await editor(page, () => window.studbench.editor.state.mode)).toBe('placing');
        expect(await azimuth(page), 'one finger does not turn the view').toBe(before);
        await expect(page.locator('#turn-view')).toHaveClass(/pulse/); // the way to turn the view now
        expect(await editor(page, () => window.studbench.editor.state.ghost.visible)).toBe(false);
        // the same stroke, but the finger rests on the spot and looks before it lifts: an aim, it goes down
        const spot = await at(page, -60, 0, 40);
        const start2 = await at(page, 40, 0, 40);
        expect(await onView(page, spot) && await onView(page, start2)).toBe(true);
        await touch.down(start2);
        for (let i = 1; i <= 8; i += 1) await touch.move({ x: start2.x + ((spot.x - start2.x) * i) / 8, y: start2.y + ((spot.y - start2.y) * i) / 8 });
        await expect.poll(() => editor(page, () => window.studbench.editor.state.result?.valid)).toBe(true);
        await rest(page);
        await touch.up();
        await expect.poll(() => size(page)).toBe(2);
        // a plain tap still places
        await settled(page);
        const tap = await at(page, 60, 0, -60);
        expect(await onView(page, tap)).toBe(true);
        await touch.down(tap);
        await touch.up();
        await expect.poll(() => size(page)).toBe(3);
      });
    });
  }
}
