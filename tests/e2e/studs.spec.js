// Real studs from the part files (#161): a brick does not stick on a tile (no studs on top), a 1 x 2
// plate on a jumper sits half a stud over; the stability check counts the jumper's stud; saving and
// opening again keeps the half-stud position.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, ready, action, answer, LOAD, drawn } from './fixtures.js';
import { FIXTURE_LIBRARY } from '../helpers/zip.js';

// the fixture library's tile (3069b, no stud primitive) and jumper (3794b, one stud.dat in the middle)
const INDEX = [
  '3001.dat\tBrick  2 x  4\t\tPart',
  '3023.dat\tPlate  1 x  2\t\tPart',
  '3069b.dat\tTile  1 x  2 with Groove\t\tPart',
  '3794b.dat\tPlate  1 x  2 with Groove with 1 Centre Stud\t\tPart',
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
const parts = (page) => run(page, () => window.studbench.editor.model.parts.map(({ part, position, rotation }) => ({ part, position, rotation })));
const studsOf = (page, part) => run(page, (p) => window.studbench.editor.sizes.get(p)?.studs ?? null, part);
const result = (page) => run(page, () => {
  const r = window.studbench.editor.state.result;
  return r && { position: r.position, valid: r.valid, reason: r.reason };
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
}

test('a brick does not stick on a tile; a plate on a jumper sits half a stud over and holds; saving keeps it', async ({ page }) => {
  test.setTimeout(90000);
  await start(page);
  await run(page, () => {
    const { model } = window.studbench.editor;
    model.add({ part: '3069b.dat', colour: 15, position: { x: -60, y: -8, z: 10 } });
    model.add({ part: '3794b.dat', colour: 4, position: { x: 60, y: -8, z: 10 } });
  });
  await expect.poll(() => drawn(page), LOAD).toBe(2);
  await expect.poll(() => studsOf(page, '3069b.dat'), LOAD).toEqual([]);
  await expect.poll(() => studsOf(page, '3794b.dat'), LOAD).toEqual([{ x: 0, y: 0, z: 0 }]);

  // a brick over the tile: red, "no studs", and a click places nothing
  await choose(page, '3001.dat', 'brick');
  await hover(page, -62, -8, 12);
  await hover(page, -60, -8, 10);
  await expect.poll(async () => (await result(page))?.valid).toBe(false);
  expect((await result(page)).reason).toBe('there are no studs there to hold it');
  await expect(page.locator('#ghost-status')).toContainText('no studs');
  await page.mouse.down();
  await page.mouse.up();
  expect(await run(page, () => window.studbench.editor.model.size)).toBe(2);
  await page.keyboard.press('Escape');

  // a 1 x 2 plate over the jumper's right half: one of its stud holes on the jumper's stud, half a stud over
  await choose(page, '3023.dat', 'plate 1 x 2');
  await hover(page, 62, -8, 10);
  await hover(page, 64, -8, 10);
  await expect.poll(() => result(page)).toEqual({ position: { x: 70, y: -16, z: 10 }, valid: true, reason: '' });
  await page.mouse.down();
  await page.mouse.up();
  await expect.poll(async () => (await parts(page))[2]).toEqual({ part: '3023.dat', position: { x: 70, y: -16, z: 10 }, rotation: 0 });
  await page.keyboard.press('Escape');

  // the stability check: the plate is held by one stud (a weak joint), nothing floats
  const check = () => run(page, async () => {
    const { checkStability } = await import('/js/stability.js');
    const { editor } = window.studbench;
    return checkStability(editor.model.parts, (p) => editor.sizes.get(p), editor.joints());
  });
  expect(await check()).toEqual({ floating: [], weak: [{ a: 2, b: 3, falls: [3] }] });

  // saved and opened again: every part where it was
  const before = await parts(page);
  const [download] = await Promise.all([page.waitForEvent('download'), action(page, 'Save .ldr')]);
  const text = readFileSync(await download.path(), 'utf8');
  await action(page, 'New');
  await answer(page, true);
  await expect.poll(() => drawn(page), LOAD).toBe(0);
  await page.locator('#file-input').setInputFiles({ name: 'studs.ldr', mimeType: 'text/plain', buffer: Buffer.from(text) });
  await expect.poll(() => drawn(page), LOAD).toBe(3);
  expect(await parts(page)).toEqual(before);
  await expect.poll(() => studsOf(page, '3794b.dat'), LOAD).toEqual([{ x: 0, y: 0, z: 0 }]);
  const again = await check();
  expect(again.floating).toEqual([]);
  expect(again.weak).toHaveLength(1); // the plate on the jumper's one stud
});
