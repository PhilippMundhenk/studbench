// Connection-aware snapping: a Technic pin goes into a hole, a Technic brick onto the pin (#45).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, ready, LOAD } from './fixtures.js';
import { FIXTURE_LIBRARY } from '../helpers/zip.js';

// the fixture library has a Technic brick 1 x 2 with a hole (3700, built from peghole.dat) and a pin (3673)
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
}

const run = (page, fn, arg) => page.evaluate(fn, arg);
const parts = (page) => run(page, () => window.studbench.editor.model.parts.map(({ part, position, rotation }) => ({ part, position, rotation })));
async function hover(page, x, y, z) {
  const p = await run(page, (q) => window.studbench.editor.screenPoint(q), { x, y, z });
  await page.mouse.move(p.x, p.y, { steps: 2 });
  return p;
}
async function choose(page, part) {
  await page.getByLabel('Search').fill(part.replace('.dat', ''));
  await page.locator(`.part-tile[data-part="${part}"]`).click();
  await expect.poll(() => run(page, () => {
    const { state } = window.studbench.editor;
    return state.mode === 'placing' && state.ghost ? state.spec.part : '';
  }), LOAD).toBe(part);
}
const ghost = (page) => page.locator('#ghost-status');

test('a pin snaps into a Technic hole and a Technic brick onto the pin; bricks still snap to studs', async ({ page }) => {
  await start(page);
  await run(page, () => window.studbench.editor.model.add({ part: '3700.dat', colour: 4, position: { x: 0, y: -24, z: 0 } }));
  await expect.poll(() => run(page, () => window.studbench.editor.connectors.get('3700.dat')?.length)).toBe(1);

  await choose(page, '3673.dat');
  await expect.poll(() => run(page, () => window.studbench.editor.connectors.get('3673.dat')?.length)).toBe(2);
  await hover(page, 0, -14, -12);
  await hover(page, 0, -14, -10);
  await expect(ghost(page)).toHaveText('connects here');
  await page.mouse.down();
  await page.mouse.up();
  await expect.poll(() => parts(page)).toEqual([
    { part: '3700.dat', position: { x: 0, y: -24, z: 0 }, rotation: 0 },
    { part: '3673.dat', position: { x: 0, y: -14, z: -10 }, rotation: 1 },
  ]);
  await page.keyboard.press('Escape');

  // a second Technic brick goes onto the free end of the pin, next to the first
  await choose(page, '3700.dat');
  await hover(page, 0, -14, -22);
  await hover(page, 0, -14, -20);
  await expect(ghost(page)).toHaveText('connects here');
  await page.mouse.down();
  await page.mouse.up();
  await expect.poll(async () => (await parts(page))[2]).toEqual({ part: '3700.dat', position: { x: 0, y: -24, z: -20 }, rotation: 0 });
  await page.keyboard.press('Escape');

  // a plain brick on the baseplate still snaps to the studs
  await choose(page, '3001.dat');
  await hover(page, 205, 0, 205);
  await expect(ghost(page)).toHaveText('fits here');
});
