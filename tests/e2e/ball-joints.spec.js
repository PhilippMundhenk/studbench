// Ball joints and tow balls (#169): a trailer's socket hitched onto a car's tow ball, facing away; Turn
// turns it about the ball; the hitch holds; saving and opening again keeps it.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, ready, action, answer, LOAD, drawn } from './fixtures.js';
import { FIXTURE_LIBRARY } from '../helpers/zip.js';

// the fixture library's plate with a tow ball (3184) and plate with a tow ball socket (3183a)
const INDEX = ['3184.dat\tPlate  1 x  4 with Towball\t\tPart', '3183a.dat\tPlate  1 x  4 with Towball Socket Long with  2 Slots\t\tPart'].join('\n');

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
const parts = (page) => run(page, () => window.studbench.editor.model.parts.map(({ part, position, rotation, swing }) => ({ part, position, rotation, swing: swing ?? 0 })));
async function hover(page, p) {
  const s = await run(page, (q) => window.studbench.editor.screenPoint(q), p);
  await page.mouse.move(s.x, s.y, { steps: 2 });
}

test('a trailer hitched to a car with a tow ball turns about it and is held; saving keeps it', async ({ page }) => {
  test.setTimeout(90000);
  await start(page);
  await run(page, () => window.studbench.editor.model.add({ part: '3184.dat', colour: 4, position: { x: 0, y: -8, z: 10 } }));
  await expect.poll(() => drawn(page), LOAD).toBe(1);
  await expect.poll(() => run(page, () => window.studbench.editor.connectors.get('3184.dat')?.length), LOAD).toBe(1);

  await page.getByLabel('Search').fill('socket');
  await page.locator('.part-tile[data-part="3183a.dat"]').first().click();
  await expect.poll(() => run(page, () => window.studbench.editor.state.mode), LOAD).toBe('placing');
  await expect.poll(() => run(page, () => window.studbench.editor.connectors.get('3183a.dat')?.length), LOAD).toBe(1);
  // the ball is in front of the car at (0, -4, -18)
  await hover(page, { x: 1, y: -4, z: -18 });
  await hover(page, { x: 0, y: -4, z: -18 });
  await expect(page.locator('#ghost-status')).toHaveText('connects here');
  await page.mouse.down();
  await page.mouse.up();
  await expect.poll(async () => (await parts(page)).length).toBe(2);
  expect((await parts(page))[1]).toEqual({ part: '3183a.dat', position: { x: 0, y: -8, z: -40.5 }, rotation: 2, swing: 0 });
  await page.keyboard.press('Escape');

  // Turn: the trailer turns 22.5 degrees about the ball
  await run(page, () => window.studbench.editor.select(2));
  await page.locator('#rotate-part').click();
  await expect.poll(async () => (await parts(page))[1]).toEqual({ part: '3183a.dat', position: { x: -8.61, y: -8, z: -38.787 }, rotation: 2, swing: 22.5 });
  expect(await run(page, () => window.studbench.editor.joints())).toEqual([{ a: 1, b: 2 }]);

  const before = await parts(page);
  const [download] = await Promise.all([page.waitForEvent('download'), action(page, 'Save .ldr')]);
  const text = readFileSync(await download.path(), 'utf8');
  await action(page, 'New');
  await answer(page, true);
  await expect.poll(() => drawn(page), LOAD).toBe(0);
  await page.locator('#file-input').setInputFiles({ name: 'hitch.ldr', mimeType: 'text/plain', buffer: Buffer.from(text) });
  await expect.poll(() => drawn(page), LOAD).toBe(2);
  expect(await parts(page)).toEqual(before);
  await expect.poll(() => run(page, () => window.studbench.editor.joints().length), LOAD).toBe(1);
});
