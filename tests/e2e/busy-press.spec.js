// A quick press-drag on a busy page (#233), by real touch on a phone and a tablet: right after the start,
// with the palette drawing its part pictures (warm-up on, nothing cached), and with a 600 ms block of the
// page's main thread between the press and its first move. The selected part must move, and the press must
// never become a long press (Select more stays off).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, ready, LOAD, drawn } from './fixtures.js';
import { FIXTURE_LIBRARY } from '../helpers/zip.js';

async function start(page) {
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
  const send = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p, id) => ({ x: p.x, y: p.y, id })) });
  return { down: (p) => send('touchStart', [p]), move: (p) => send('touchMove', [p]), up: () => send('touchEnd', []) };
}

const editor = (page, fn, arg) => page.evaluate(fn, arg);
const at = (page, x, y, z) => editor(page, (p) => window.studbench.editor.screenPoint(p), { x, y, z });
const place = (page) => editor(page, () => window.studbench.editor.model.get(1).position);
const more = (page) => editor(page, () => window.studbench.editor.state.more);

/** A point on part 1 where the app picks it and nothing covers it (on a phone the context bar may sit over it). */
const grabPoint = (page) => editor(page, () => {
  const { editor: ed } = window.studbench;
  const p = ed.model.get(1).position;
  return [[0, 0, 0], [0, 12, -20], [-30, 0, 0], [30, 0, 0], [0, 12, 20]].map(([dx, dy, dz]) => ed.screenPoint({ x: p.x + dx, y: p.y + dy, z: p.z + dz }))
    .find((q) => document.elementFromPoint(q.x, q.y)?.id === 'scene' && ed.pickPart(q.x, q.y) === 1) ?? null;
});

/** The finger's path: a quick drag of `dx` px to the right, in eight moves. */
const path = (from, dx) => Array.from({ length: 8 }, (_, i) => ({ x: from.x + (dx * (i + 1)) / 8, y: from.y }));

const SCREENS = [
  ['a phone', { width: 390, height: 844 }],
  ['a tablet', { width: 820, height: 1180 }],
];

for (const [where, viewport] of SCREENS) {
  test.describe(`on ${where}`, () => {
    test.use({ viewport, hasTouch: true, isMobile: true });

    test('a quick press-drag on a busy page moves the part and is never a long press, also with the main thread blocked for 600 ms (#233)', async ({ page }) => {
      test.setTimeout(90000);
      await start(page);
      const touch = await fingers(page);
      await editor(page, () => window.studbench.editor.model.add({ part: '3001.dat', colour: 4, position: { x: 0, y: -24, z: 0 } }));
      await expect.poll(() => drawn(page), LOAD).toBe(1);
      // select it by a tap, while the palette is still busy with its pictures
      await expect.poll(() => grabPoint(page), LOAD).not.toBeNull();
      const tapAt = await grabPoint(page);
      await expect(async () => {
        if (!(await editor(page, () => window.studbench.editor.state.selection.has(1)))) {
          await touch.down(tapAt);
          await touch.up();
        }
        expect(await editor(page, () => window.studbench.editor.state.selection.has(1))).toBe(true);
      }).toPass({ timeout: 15000 });
      expect(await more(page)).toBe(false);

      // 1. a quick press-drag (the events go out together, as from a quick finger)
      await expect.poll(() => grabPoint(page), LOAD).not.toBeNull();
      let from = await grabPoint(page);
      const before = await place(page);
      await Promise.all([touch.down(from), ...path(from, 70).map((p) => touch.move(p)), touch.up()]);
      await expect.poll(async () => (await place(page)).x, LOAD).not.toBe(before.x);
      expect(await more(page), 'not a long press').toBe(false);

      // 2. the same, with the page's main thread blocked for 600 ms between the press and its first move:
      //    the long-press time passes while the moves wait in the queue
      await expect.poll(() => grabPoint(page), LOAD).not.toBeNull();
      from = await grabPoint(page);
      const second = await place(page);
      await touch.down(from);
      await editor(page, () => { setTimeout(() => { const end = performance.now() + 600; while (performance.now() < end) { /* busy */ } }, 0); });
      await Promise.all([...path(from, -70).map((p) => touch.move(p)), touch.up()]);
      await expect.poll(async () => (await place(page)).x, LOAD).not.toBe(second.x);
      expect(await more(page), 'not a long press').toBe(false);
      expect(await editor(page, () => [...window.studbench.editor.state.selection])).toEqual([1]);
    });
  });
}
