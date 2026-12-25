// Bars and clips (#167): a 3L bar goes into a clip plate, on its side and through the clip; Turn turns
// it end for end; it is held (nothing floats); saving and opening again keeps it.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, ready, action, answer, LOAD, drawn } from './fixtures.js';
import { FIXTURE_LIBRARY } from '../helpers/zip.js';

// the fixture library's plate 1 x 1 with a horizontal clip (6019, built from clip3.dat) and bar 3L (87994)
const INDEX = ['6019.dat\tPlate  1 x  1 with Clip Horizontal\t\tPart', '87994.dat\tBar  3L\t\tPart'].join('\n');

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

const run = (page, fn, arg) => page.evaluate(fn, arg);
const parts = (page) => run(page, () => window.studbench.editor.model.parts.map(({ part, position, rotation, tilt }) => ({ part, position, rotation, tilt: tilt ?? 0 })));
const result = (page) => run(page, () => {
  const r = window.studbench.editor.state.result;
  return r && { position: r.position, rotation: r.rotation, tilt: r.tilt ?? 0, valid: r.valid, connected: !!r.connected };
});
async function hover(page, x, y, z) {
  const p = await run(page, (q) => window.studbench.editor.screenPoint(q), { x, y, z });
  await page.mouse.move(p.x, p.y, { steps: 2 });
}

test('a 3L bar goes into a clip plate on its side; Turn turns it round; held; kept when saved', async ({ page }) => {
  test.setTimeout(90000);
  await start(page);
  await run(page, () => window.studbench.editor.model.add({ part: '6019.dat', colour: 0, position: { x: 0, y: -8, z: 10 } }));
  await expect.poll(() => drawn(page), LOAD).toBe(1);
  await expect.poll(() => run(page, () => window.studbench.editor.connectors.get('6019.dat')?.length), LOAD).toBe(1);

  await page.getByLabel('Search').fill('bar');
  await page.locator('.part-tile[data-part="87994.dat"]').first().click();
  await expect.poll(() => run(page, () => window.studbench.editor.state.mode), LOAD).toBe('placing');
  await expect.poll(() => run(page, () => window.studbench.editor.connectors.get('87994.dat')?.length), LOAD).toBe(1);
  // the clip is in front of the plate, at (0, -6, -10)
  await hover(page, 2, -6, -10);
  await hover(page, 1, -6, -10);
  await expect.poll(() => result(page)).toEqual({ position: { x: -30, y: -6, z: -10 }, rotation: 1, tilt: 2, valid: true, connected: true });
  await page.locator('#rotate-part').click();
  await hover(page, 1, -6, -10);
  await expect.poll(() => result(page)).toEqual({ position: { x: 30, y: -6, z: -10 }, rotation: 3, tilt: 2, valid: true, connected: true });
  await page.mouse.down();
  await page.mouse.up();
  await expect.poll(async () => (await parts(page)).length).toBe(2);
  expect((await parts(page))[1]).toEqual({ part: '87994.dat', position: { x: 30, y: -6, z: -10 }, rotation: 3, tilt: 2 });
  await page.keyboard.press('Escape');

  expect(await run(page, () => window.studbench.editor.joints())).toEqual([{ a: 1, b: 2 }]);
  const floating = () => run(page, async () => {
    const { checkStability } = await import('/js/stability.js');
    const { editor } = window.studbench;
    return checkStability(editor.model.parts, (p) => editor.sizes.get(p), editor.joints()).floating;
  });
  expect(await floating()).toEqual([]);

  const before = await parts(page);
  const [download] = await Promise.all([page.waitForEvent('download'), action(page, 'Save .ldr')]);
  const text = readFileSync(await download.path(), 'utf8');
  await action(page, 'New');
  await answer(page, true);
  await expect.poll(() => drawn(page), LOAD).toBe(0);
  await page.locator('#file-input').setInputFiles({ name: 'bar.ldr', mimeType: 'text/plain', buffer: Buffer.from(text) });
  await expect.poll(() => drawn(page), LOAD).toBe(2);
  expect(await parts(page)).toEqual(before);
  await expect.poll(async () => (await floating()).length, LOAD).toBe(0);
});
