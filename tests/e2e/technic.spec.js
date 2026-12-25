// Technic completion (#168): an axle read from its end faces goes through a Technic brick's hole, a gear
// read from its axle hole and teeth goes onto the axle's other end; all three hold each other; saving and
// opening again keeps them.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, ready, action, answer, LOAD, drawn } from './fixtures.js';
import { FIXTURE_LIBRARY } from '../helpers/zip.js';

// the fixture library's Technic brick 1 x 2 with a hole (3700), axle 2 (3704, axleend2.dat) and gear 8 (3647)
const INDEX = ['3700.dat\tTechnic Brick  1 x  2 with Hole\tTechnic\tPart', '3704.dat\tTechnic Axle  2\tTechnic\tPart', '3647.dat\tTechnic Gear  8 Tooth\tTechnic\tPart'].join('\n');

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
async function hover(page, p) {
  const s = await run(page, (q) => window.studbench.editor.screenPoint(q), p);
  await page.mouse.move(s.x, s.y, { steps: 2 });
}
async function choose(page, part, words) {
  await page.getByLabel('Search').fill(words);
  await page.locator(`.part-tile[data-part="${part}"]`).first().click();
  await expect.poll(() => run(page, () => window.studbench.editor.state.mode), LOAD).toBe('placing');
  await expect.poll(() => run(page, (p) => window.studbench.editor.connectors.get(p)?.length ?? 0, part), LOAD).toBeGreaterThan(0);
}
const connectsHere = (page) => expect(page.locator('#ghost-status')).toHaveText('connects here');

test('an axle through a Technic brick and a gear on it: they hold each other; saving keeps them', async ({ page }) => {
  test.setTimeout(90000);
  await start(page);
  await run(page, () => window.studbench.editor.model.add({ part: '3700.dat', colour: 72, position: { x: 0, y: -24, z: 0 } }));
  await expect.poll(() => drawn(page), LOAD).toBe(1);
  await expect.poll(() => run(page, () => window.studbench.editor.connectors.get('3700.dat')?.length), LOAD).toBe(1);

  // the axle: read from its end faces (two axle connectors), into the brick's hole along z
  await choose(page, '3704.dat', 'axle 2');
  expect(await run(page, () => window.studbench.editor.connectors.get('3704.dat').map((c) => c.kind))).toEqual(['axle', 'axle']);
  await hover(page, { x: 1, y: -14, z: -10 });
  await hover(page, { x: 0, y: -14, z: -10 });
  await connectsHere(page);
  await page.mouse.down();
  await page.mouse.up();
  await expect.poll(async () => (await parts(page)).length).toBe(2);
  const axle = (await parts(page))[1];
  expect(axle.rotation % 2).toBe(1); // along z
  expect([axle.position.x, axle.position.y]).toEqual([0, -14]);
  await page.keyboard.press('Escape');

  // the gear: onto the axle's free end
  await choose(page, '3647.dat', 'gear 8');
  const free = { x: 0, y: -14, z: axle.position.z * 2 };
  await hover(page, { ...free, x: 1 });
  await hover(page, free);
  await connectsHere(page);
  await page.mouse.down();
  await page.mouse.up();
  await expect.poll(async () => (await parts(page)).length).toBe(3);
  expect((await parts(page))[2].position).toEqual(free);
  await page.keyboard.press('Escape');
  expect(await run(page, () => window.studbench.editor.joints().sort((x, y) => x.a - y.a || x.b - y.b))).toEqual([{ a: 1, b: 2 }, { a: 2, b: 3 }]);

  const before = await parts(page);
  const [download] = await Promise.all([page.waitForEvent('download'), action(page, 'Save .ldr')]);
  const text = readFileSync(await download.path(), 'utf8');
  await action(page, 'New');
  await answer(page, true);
  await expect.poll(() => drawn(page), LOAD).toBe(0);
  await page.locator('#file-input').setInputFiles({ name: 'technic.ldr', mimeType: 'text/plain', buffer: Buffer.from(text) });
  await expect.poll(() => drawn(page), LOAD).toBe(3);
  expect(await parts(page)).toEqual(before);
  await expect.poll(() => run(page, () => window.studbench.editor.joints().length), LOAD).toBe(2);
});
