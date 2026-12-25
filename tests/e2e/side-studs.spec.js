// Side studs (#166): a tile goes on a brick's side stud, on its side in front of the brick; Turn rolls it;
// it is held (nothing floats); saving and opening again keeps it.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, ready, action, answer, LOAD, drawn } from './fixtures.js';
import { FIXTURE_LIBRARY } from '../helpers/zip.js';

// the fixture library's brick 1 x 1 with a stud on its front (87087) and tile 1 x 1 (3070b)
const INDEX = ['87087.dat\tBrick  1 x  1 with Stud on 1 Side\t\tPart', '3070b.dat\tTile  1 x  1 with Groove\t\tPart'].join('\n');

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
  return r && { position: r.position, tilt: r.tilt ?? 0, valid: r.valid, connected: !!r.connected };
});
async function hover(page, x, y, z) {
  const p = await run(page, (q) => window.studbench.editor.screenPoint(q), { x, y, z });
  await page.mouse.move(p.x, p.y, { steps: 2 });
}

test('a tile on a brick\'s side stud: on its side in front of it, rolled by Turn, held, kept when saved', async ({ page }) => {
  test.setTimeout(90000);
  await start(page);
  await run(page, () => window.studbench.editor.model.add({ part: '87087.dat', colour: 4, position: { x: 10, y: -24, z: 10 } }));
  await expect.poll(() => drawn(page), LOAD).toBe(1);
  // its stud on the front (z = 0 in the model) is read from the file
  await expect.poll(() => run(page, () => window.studbench.editor.sizes.get('87087.dat')?.studs?.length ?? 0), LOAD).toBe(1);

  await page.getByLabel('Search').fill('tile');
  await page.locator('.part-tile[data-part="3070b.dat"]').first().click();
  await expect.poll(() => run(page, () => window.studbench.editor.state.mode), LOAD).toBe('placing');
  // the pointer on the brick's front face, at the side stud
  await hover(page, 11, -15, 0);
  await hover(page, 10, -14, 0);
  await expect.poll(() => result(page)).toEqual({ position: { x: 10, y: -14, z: -8 }, tilt: 2, valid: true, connected: true });
  // Turn rolls it about the stud: another way round, the same place
  await page.locator('#rotate-part').click();
  await hover(page, 10, -14, 0);
  await expect.poll(async () => (await result(page))?.tilt).toBe(3);
  await page.mouse.down();
  await page.mouse.up();
  await expect.poll(async () => (await parts(page)).length).toBe(2);
  expect((await parts(page))[1]).toEqual({ part: '3070b.dat', position: { x: 10, y: -14, z: -8 }, rotation: 0, tilt: 3 });
  await page.keyboard.press('Escape');

  // held by the side stud
  expect(await run(page, () => window.studbench.editor.joints())).toEqual([{ a: 1, b: 2 }]);
  const floating = () => run(page, async () => {
    const { checkStability } = await import('/js/stability.js');
    const { editor } = window.studbench;
    return checkStability(editor.model.parts, (p) => editor.sizes.get(p), editor.joints()).floating;
  });
  expect(await floating()).toEqual([]);

  // saved and opened again
  const before = await parts(page);
  const [download] = await Promise.all([page.waitForEvent('download'), action(page, 'Save .ldr')]);
  const text = readFileSync(await download.path(), 'utf8');
  await action(page, 'New');
  await answer(page, true);
  await expect.poll(() => drawn(page), LOAD).toBe(0);
  await page.locator('#file-input').setInputFiles({ name: 'side.ldr', mimeType: 'text/plain', buffer: Buffer.from(text) });
  await expect.poll(() => drawn(page), LOAD).toBe(2);
  expect(await parts(page)).toEqual(before);
  await expect.poll(async () => (await floating()).length, LOAD).toBe(0);
});
