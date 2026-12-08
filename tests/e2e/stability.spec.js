// Stability check: floating parts and weak joints (#40).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, ready, axe } from './fixtures.js';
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
  await expect(page.locator('html')).toHaveAttribute('data-library', 'server');
}

const run = (page, fn, arg) => page.evaluate(fn, arg);
const marks = (page) => run(page, () => window.studbench.stability.marks);

test('floating parts and single-stud joints are listed in plain words, framed in the view and follow changes', async ({ page }) => {
  await start(page);
  await run(page, () => {
    const { model } = window.studbench.editor;
    model.add({ part: '3001.dat', colour: 4, position: { x: 0, y: -24, z: 0 } }); // on the plate
    model.add({ part: '3023.dat', colour: 1, position: { x: 40, y: -32, z: 10 } }); // one stud on the brick's corner
    model.add({ part: '3003.dat', colour: 14, position: { x: 200, y: -100, z: 0 } }); // in the air
  });
  await expect.poll(() => run(page, () => window.studbench.editor.objects.size)).toBe(3);
  await page.getByRole('button', { name: 'Check stability' }).click();
  const panel = page.locator('#stability-panel');
  await expect(panel).toBeVisible();
  const summary = page.locator('#stability-summary');
  await expect(summary).toHaveText('1 floating part, 1 weak joint. Red frames float, amber frames hold by a single stud.');
  const items = page.locator('#stability-list button');
  await expect(items).toHaveText([
    'Brick 2 x 2, Yellow floats: no studs hold it to the baseplate or to the parts on it.',
    'Plate 1 x 2, Blue holds on to Brick 2 x 4, Red by a single stud; 1 part would come off.',
  ]);
  expect(await marks(page)).toBe(3); // the floating brick, and both parts of the weak joint
  await axe(page);

  await items.first().click();
  expect(await run(page, () => window.studbench.editor.state.selected)).toBe(3);

  // the check follows the model while the panel is open
  await run(page, () => window.studbench.editor.model.remove(3));
  await expect(summary).toHaveText('0 floating parts, 1 weak joint. Red frames float, amber frames hold by a single stud.');
  await run(page, () => window.studbench.editor.model.update(2, { position: { x: 0 } }));
  await expect(summary).toHaveText('Everything is held by studs: no floating parts and no weak joints.');
  await expect(items).toHaveCount(0);
  expect(await marks(page)).toBe(0);
  await run(page, () => window.studbench.editor.model.clear());
  await expect(summary).toHaveText('The model has no parts yet.');

  await page.getByRole('button', { name: 'Close' }).and(page.locator('#stability-close')).click();
  await expect(panel).toBeHidden();
  await expect(page.getByRole('button', { name: 'Check stability' })).toBeFocused();
  await run(page, () => window.studbench.editor.model.add({ part: '3003.dat', colour: 14, position: { x: 200, y: -100, z: 0 } }));
  expect(await marks(page)).toBe(0); // no check while the panel is closed
});
