// Turning parts in every direction (#164): Tip over lays a brick on its side from the toolbar (also while
// placing, and with T); undo takes it back; saving writes its matrix and opening the file keeps it; kids
// mode has no Tip over.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, ready, action, answer, axe, menuItem, LOAD, drawn } from './fixtures.js';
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
}

const run = (page, fn, arg) => page.evaluate(fn, arg);
const parts = (page) => run(page, () => window.studbench.editor.model.parts.map(({ part, position, rotation, tilt }) => ({ part, position, rotation, tilt: tilt ?? 0 })));

test('Tip over lays a brick on its side from the toolbar Tools menu; undo, save and open keep it', async ({ page }) => {
  test.setTimeout(90000);
  await start(page);
  await run(page, () => window.studbench.editor.model.add({ part: '3001.dat', colour: 4, position: { x: 0, y: -24, z: 10 } }));
  await expect.poll(() => drawn(page), LOAD).toBe(1);
  const tip = menuItem(page, 'Tip over'); // in the Tools menu: every screen has room for it
  await expect(tip).toBeDisabled(); // nothing selected
  await expect(tip).toHaveAttribute('aria-keyshortcuts', 'T');

  // select it and tip it over: on its side, its bottom stays on the baseplate (24 deep behind its origin)
  await run(page, () => window.studbench.editor.select(1));
  await expect(tip).toBeEnabled();
  await action(page, 'Tip over');
  await expect.poll(() => parts(page)).toEqual([{ part: '3001.dat', position: { x: 0, y: -20, z: 10 }, rotation: 0, tilt: 2 }]);
  await expect(page.locator('#edit-status')).toContainText('Tipped');
  // undo puts it upright again, redo lays it down
  await page.locator('#undo').click();
  await expect.poll(async () => (await parts(page))[0].tilt).toBe(0);
  await page.locator('#redo').click();
  await expect.poll(async () => (await parts(page))[0].tilt).toBe(2);
  // picked by its real shape (#187): a click on top of the brick on its side, 40 high, where the upright
  // brick (24 high) never reached
  await run(page, () => window.studbench.editor.select(null));
  const top = await run(page, (q) => window.studbench.editor.screenPoint(q), { x: 20, y: -40, z: 22 });
  await page.mouse.click(top.x, top.y);
  await expect.poll(() => run(page, () => [...window.studbench.editor.state.selection])).toEqual([1]);
  for (const theme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: theme });
    await axe(page);
  }

  // while placing, T tips the part that is placed: a second brick upside down after two
  await run(page, () => window.studbench.editor.select(null));
  await page.getByLabel('Search').fill('3001');
  await page.locator('.part-tile[data-part="3001.dat"]').first().click();
  await expect.poll(() => run(page, () => window.studbench.editor.state.mode), LOAD).toBe('placing');
  await page.keyboard.press('t');
  await page.keyboard.press('t');
  await expect.poll(() => run(page, () => window.studbench.editor.state.tilt)).toBe(1);
  const spot = await run(page, () => window.studbench.editor.screenPoint({ x: 120, y: 0, z: 60 }));
  await page.mouse.move(spot.x, spot.y, { steps: 2 });
  await expect(page.locator('#ghost-status')).toHaveText('fits here');
  await page.mouse.down();
  await page.mouse.up();
  await expect.poll(async () => (await parts(page)).length).toBe(2);
  // upside down: the body above its origin, which is on the plate
  expect((await parts(page))[1]).toEqual({ part: '3001.dat', position: { x: 120, y: 0, z: 60 }, rotation: 0, tilt: 1 });
  await page.keyboard.press('Escape');

  // saved: the matrix of a brick on its side; opened again: every part as it was
  const before = await parts(page);
  const [download] = await Promise.all([page.waitForEvent('download'), action(page, 'Save .ldr')]);
  const text = readFileSync(await download.path(), 'utf8');
  expect(text).toMatch(/^1 4 0 -20 10 1 0 0 0 0 -1 0 1 0 3001\.dat$/m);
  await action(page, 'New');
  await answer(page, true);
  await expect.poll(() => drawn(page), LOAD).toBe(0);
  await page.locator('#file-input').setInputFiles({ name: 'tipped.ldr', mimeType: 'text/plain', buffer: Buffer.from(text) });
  await expect.poll(() => drawn(page), LOAD).toBe(2);
  expect(await parts(page)).toEqual(before);
});

test('kids mode keeps the one Turn: no Tip over', async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('studbench.profiles')) localStorage.setItem('studbench.profiles', JSON.stringify({ active: 'p1', list: [{ id: 'main', name: 'Family', kids: false }, { id: 'p1', name: 'Mia', kids: true }] }));
  });
  await start(page);
  await expect(page.locator('html')).toHaveAttribute('data-kids', 'true');
  await expect(page.locator('#tip-part')).toBeHidden();
  await run(page, () => window.studbench.editor.model.add({ part: '3001.dat', colour: 4, position: { x: 0, y: -24, z: 10 } }));
  await expect.poll(() => drawn(page), LOAD).toBe(1);
  await run(page, () => window.studbench.editor.select(1));
  await page.keyboard.press('t');
  expect((await parts(page))[0].tilt).toBe(0);
});
