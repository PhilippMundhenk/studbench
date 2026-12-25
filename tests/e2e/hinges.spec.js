// Hinges and turntables (#165): a hinge top tilted up by 45 degrees on its base while placing (Turn
// twice), a turntable top that turns on its base in steps of 15 degrees when selected; nothing floats;
// saving and opening again keeps the angles.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, ready, action, answer, LOAD, drawn } from './fixtures.js';
import { FIXTURE_LIBRARY } from '../helpers/zip.js';

// the fixture library's hinge brick 1 x 2 base (3937) and top (3938), turntable 2 x 2 base (3680) and top (3679)
const INDEX = [
  '3937.dat\tHinge  1 x  2 Base\t\tPart', '3938.dat\tHinge  1 x  2 Top\t\tPart',
  '3680.dat\tTurntable  2 x  2 Plate Base\t\tPart', '3679.dat\tTurntable  2 x  2 Plate Top\t\tPart',
].join('\n');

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
const parts = (page) => run(page, () => window.studbench.editor.model.parts.map(({ part, position, rotation, swing, bend }) => ({ part, position, rotation, swing: swing ?? 0, bend: bend ?? 0 })));
const result = (page) => run(page, () => {
  const r = window.studbench.editor.state.result;
  return r && { position: r.position, bend: r.bend ?? 0, valid: r.valid, connected: !!r.connected };
});
async function hover(page, x, y, z) {
  const p = await run(page, (q) => window.studbench.editor.screenPoint(q), { x, y, z });
  await page.mouse.move(p.x, p.y, { steps: 2 });
}
async function choose(page, part, words) {
  await page.getByLabel('Search').fill(words);
  await page.locator(`.part-tile[data-part="${part}"]`).first().click();
  await expect.poll(() => run(page, () => {
    const { state } = window.studbench.editor;
    return state.mode === 'placing' && state.ghost ? state.spec.part : '';
  }), LOAD).toBe(part);
  await expect.poll(() => run(page, (p) => window.studbench.editor.connectors.get(p)?.length, part), LOAD).toBeGreaterThan(0);
}

test('a hinge top tilts up by 45 degrees; a turntable top turns on its base; saving keeps the angles', async ({ page }) => {
  test.setTimeout(90000);
  await start(page);
  await run(page, () => {
    const { model } = window.studbench.editor;
    model.add({ part: '3937.dat', colour: 7, position: { x: 0, y: -24, z: 0 } });
    model.add({ part: '3680.dat', colour: 7, position: { x: 100, y: -8, z: 0 } });
  });
  await expect.poll(() => drawn(page), LOAD).toBe(2);
  await expect.poll(() => run(page, () => window.studbench.editor.connectors.get('3680.dat')?.length), LOAD).toBe(1);

  // the hinge top: on its base flat, then Turn twice tilts it up by 45 degrees about the hinge axis
  await choose(page, '3938.dat', 'hinge top');
  await hover(page, 2, -14, 0);
  await hover(page, 1, -14, 0);
  await expect.poll(() => result(page)).toEqual({ position: { x: 0, y: -24, z: 0 }, bend: 0, valid: true, connected: true });
  await page.locator('#rotate-part').click();
  await page.locator('#rotate-part').click();
  await hover(page, 2, -14, 0);
  await expect.poll(() => result(page)).toEqual({ position: { x: 0, y: -21.071, z: -7.071 }, bend: 45, valid: true, connected: true });
  await page.mouse.down();
  await page.mouse.up();
  await expect.poll(async () => (await parts(page))[2]).toEqual({ part: '3938.dat', position: { x: 0, y: -21.071, z: -7.071 }, rotation: 0, swing: 0, bend: 45 });
  await page.keyboard.press('Escape');

  // the turntable top on its base, then turned on it by 15 degrees, twice
  await choose(page, '3679.dat', 'turntable top');
  await hover(page, 102, -8, 0);
  await hover(page, 101, -8, 0);
  await expect.poll(async () => (await result(page))?.connected).toBe(true);
  await page.mouse.down();
  await page.mouse.up();
  await expect.poll(async () => (await parts(page)).length).toBe(4);
  await page.keyboard.press('Escape');
  await run(page, () => window.studbench.editor.select(4));
  await page.locator('#rotate-part').click();
  await page.locator('#rotate-part').click();
  await expect.poll(async () => (await parts(page))[3]).toEqual({ part: '3679.dat', position: { x: 100, y: -8, z: 0 }, rotation: 0, swing: 30, bend: 0 });
  expect(await run(page, () => window.studbench.editor.joints())).toEqual([{ a: 1, b: 3 }, { a: 2, b: 4 }]);
  const check = () => run(page, async () => {
    const { checkStability } = await import('/js/stability.js');
    const { editor } = window.studbench;
    return checkStability(editor.model.parts, (p) => editor.sizes.get(p), editor.joints()).floating;
  });
  expect(await check()).toEqual([]);

  // saved and opened again: the angles are there
  const before = await parts(page);
  const [download] = await Promise.all([page.waitForEvent('download'), action(page, 'Save .ldr')]);
  const text = readFileSync(await download.path(), 'utf8');
  await action(page, 'New');
  await answer(page, true);
  await expect.poll(() => drawn(page), LOAD).toBe(0);
  await page.locator('#file-input').setInputFiles({ name: 'hinges.ldr', mimeType: 'text/plain', buffer: Buffer.from(text) });
  await expect.poll(() => drawn(page), LOAD).toBe(4);
  expect(await parts(page)).toEqual(before);
  await expect.poll(() => run(page, () => window.studbench.editor.joints().length), LOAD).toBe(2);
});
