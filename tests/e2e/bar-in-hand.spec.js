// A plain bar in a minifigure's hand (#220), by touch on a tablet: a tap at the hand's grip puts a 3L bar
// upright into it, its middle where a tool's handle goes; it is held by the hand (a joint, nothing floats).
// The exact places, Turn, saving and undo are in the snap matrix (tests/unit/snap-rows/minifig.js).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, ready, frames, LOAD, drawn } from './fixtures.js';
import { checkStability } from '../../public/js/stability.js';
import { FIXTURE_LIBRARY } from '../helpers/zip.js';

const INDEX = ['3820.dat\tMinifig Hand\t\tPart', '87994.dat\tBar  3L\t\tPart'].join('\n');
const HAND = { x: 0, y: -60, z: 0 };
const GRIP = { x: 0, y: -60.823, z: -9.895 }; // the hand's grip (minifig.js): where a tool's handle goes

async function start(page) {
  await page.route('**/ldraw/**', (route) => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname.replace(/^\/ldraw\//, ''));
    if (path === 'studbench-parts.tsv') return route.fulfill({ status: 200, contentType: 'text/tab-separated-values', body: INDEX });
    try {
      return route.fulfill({ status: 200, contentType: 'text/plain', body: readFileSync(join(FIXTURE_LIBRARY, path)) });
    } catch {
      return route.fulfill({ status: 404, body: 'Not found' });
    }
  });
  await ready(page);
  await expect(page.locator('html')).toHaveAttribute('data-library', 'server', LOAD);
}

// real touch events through the browser
async function fingers(page) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  return {
    async tap(x, y) { await send('touchStart', [[x, y]]); await send('touchEnd', []); await frames(page, 2); },
    async on(locator) {
      await locator.scrollIntoViewIfNeeded();
      const b = await locator.boundingBox();
      await this.tap(b.x + b.width / 2, b.y + b.height / 2);
    },
  };
}

const run = (page, fn, arg) => page.evaluate(fn, arg);
const parts = (page) => run(page, () => window.studbench.editor.model.parts.map(({ part, position, rotation, tilt }) => ({ part, position, rotation, tilt: tilt ?? 0 })));

test.describe('a plain bar in a hand by touch on a tablet', () => {
  test.use({ viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true });

  test('a tap at the grip puts the bar upright into the hand, held by it', async ({ page }) => {
      await start(page);
      await run(page, (p) => window.studbench.editor.model.add({ part: '3820.dat', colour: 14, position: p }), HAND);
      await expect.poll(() => drawn(page), LOAD).toBe(1);
      await expect.poll(() => run(page, () => window.studbench.editor.connectors.get('3820.dat')?.some((c) => c.kind === 'clip')), LOAD).toBe(true);
      // the bar from the palette, by touch
      await page.locator('#part-search').fill('bar 3l');
      const touch = await fingers(page);
      await touch.on(page.locator('.part-tile[data-part="87994.dat"]').first());
      await expect.poll(() => run(page, () => window.studbench.editor.state.mode), LOAD).toBe('placing');
      await expect.poll(() => run(page, () => window.studbench.editor.connectors.get('87994.dat')?.length), LOAD).toBe(1);
      // a tap right at the grip: the bar goes in upright, its middle in the hand
      await run(page, () => document.getElementById('workspace').scrollIntoView({ block: 'center' }));
      const grip = await run(page, (q) => window.studbench.editor.screenPoint(q), GRIP);
      expect(await run(page, (p) => document.elementFromPoint(p.x, p.y)?.id === 'scene', grip), 'nothing covers the grip').toBe(true);
      await touch.tap(grip.x, grip.y);
      await expect.poll(async () => (await parts(page)).length).toBe(2);
      expect((await parts(page))[1]).toEqual({ part: '87994.dat', position: { x: 0, y: -90.823, z: -9.895 }, rotation: 0, tilt: 0 });
      // held by the hand: a joint, the bar does not float
      expect(await run(page, () => window.studbench.editor.joints())).toEqual([{ a: 1, b: 2 }]);
      const floating = await run(page, () => {
        const { editor } = window.studbench;
        return { parts: editor.model.parts, sizes: Object.fromEntries(editor.model.parts.map((p) => [p.part, editor.sizes.get(p.part)])), joints: editor.joints() };
      });
      expect(checkStability(floating.parts, (p) => floating.sizes[p], floating.joints).floating).not.toContain(2); // the bar (the hand alone floats here)
  });
});
