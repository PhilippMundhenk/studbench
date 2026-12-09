// The baseplate per model (#96): size, colour, none, saved in the file; parts off the plate are flagged, never deleted.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, ready, axe, action, answer } from './fixtures.js';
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
const plate = (page) => run(page, () => {
  const b = window.studbench.view.baseplate;
  return { studs: b.studs.count, shown: b.plate.visible, colour: b.material.color.getHexString(), value: window.studbench.baseplate.value };
});

test('size, colour and no baseplate change the view and the rules; parts off the plate are flagged; the file keeps it', async ({ page }) => {
  await start(page);
  expect(await plate(page)).toEqual({ studs: 1024, shown: true, colour: 'a0a5a9', value: { width: 32, depth: 32, colour: 71, none: false } });
  await run(page, () => window.studbench.editor.model.add({ part: '3001.dat', colour: 4, position: { x: 200, y: -24, z: 0 } }));
  await expect.poll(() => run(page, () => window.studbench.editor.objects.size)).toBe(1);

  await action(page, 'Baseplate…');
  const panel = page.locator('#baseplate-panel');
  await expect(panel).toBeVisible();
  await expect(page.locator('#baseplate-now')).toHaveText('This model: 32 x 32 studs, Light Bluish Grey.');
  await axe(page);

  await page.getByRole('button', { name: '16 × 16 studs' }).click();
  expect((await plate(page)).studs).toBe(256);
  await expect(page.locator('#baseplate-outside')).toHaveText('1 part is not on the baseplate. Nothing was deleted; move it or choose a larger plate.');
  await page.getByRole('button', { name: 'Select them' }).click();
  expect(await run(page, () => [...window.studbench.editor.state.selection])).toEqual([1]);
  expect(await run(page, () => window.studbench.editor.model.size)).toBe(1);
  // the edge check follows the plate
  expect(await run(page, () => window.studbench.editor.state.mode)).toBe('idle');

  await page.locator('#baseplate-width').fill('24');
  await page.locator('#baseplate-width').dispatchEvent('change');
  expect((await plate(page)).value.width).toBe(24);
  await expect(page.locator('#baseplate-outside')).toBeHidden(); // the brick at x = 200 is on a 24-stud plate (240)

  await page.getByRole('button', { name: 'Green', exact: true }).click();
  expect((await plate(page)).colour).toBe('237841');
  await page.getByRole('button', { name: 'No baseplate' }).click();
  expect(await plate(page)).toMatchObject({ shown: false, value: { width: 24, depth: 16, colour: 2, none: true } });
  await expect(page.locator('#baseplate-status')).toContainText('Nothing was deleted');

  // saved in the file and read back
  const [ldr] = await Promise.all([page.waitForEvent('download'), action(page, 'Save .ldr')]);
  const text = readFileSync(await ldr.path(), 'utf8');
  expect(text).toContain('0 !STUDBENCH BASEPLATE NONE 24 16 2');
  await page.getByRole('button', { name: 'Show the baseplate' }).click();
  expect((await plate(page)).shown).toBe(true);
  await run(page, (t) => window.studbench.files.openText(t, 'P'), text);
  expect((await plate(page)).value).toEqual({ width: 24, depth: 16, colour: 2, none: true });

  // a new model gets the default plate
  const asks = await page.evaluate(() => window.studbench.editor.model.size > 0);
  await action(page, 'New');
  if (asks) await answer(page, true); // the app's own question (#109)
  expect((await plate(page)).value).toEqual({ width: 32, depth: 32, colour: 71, none: false });
  await page.locator('#baseplate-close').click();
  await expect(panel).toBeHidden();
});

test('a real LDraw baseplate is placed as a part, or refused in words when the library lacks it', async ({ page }) => {
  await start(page);
  // a tiny stand-in for 3811 (a flat 32 x 32 plate), routed after the library (the last route wins);
  // 3857 is not in the fixture library
  await page.route('**/ldraw/parts/3811.dat', (route) => route.fulfill({ status: 200, contentType: 'text/plain',
    body: '0 Baseplate 32 x 32\n0 Name: 3811.dat\n4 16 -320 0 -320 320 0 -320 320 0 320 -320 0 320\n4 16 -320 4 -320 -320 4 320 320 4 320 320 4 -320\n' }));
  await action(page, 'Baseplate…');
  await page.getByRole('button', { name: /Place Baseplate 16 x 32/ }).click();
  await expect(page.locator('#baseplate-status')).toHaveText('Baseplate 16 x 32 is not in your parts library.');
  expect(await run(page, () => window.studbench.editor.model.size)).toBe(0);
  await page.getByRole('button', { name: /Place Baseplate 32 x 32/ }).click();
  await expect(page.locator('#baseplate-status')).toContainText('Placed Baseplate 32 x 32 as a part');
  expect(await run(page, () => window.studbench.editor.model.parts.map((p) => p.part))).toEqual(['3811.dat']);
  expect((await plate(page)).value.none).toBe(true);
  // two parts off a small plate: said in the plural
  await run(page, () => {
    const { model } = window.studbench.editor;
    model.clear();
    model.add({ part: '3001.dat', colour: 4, position: { x: 200, y: -24, z: 0 } });
    model.add({ part: '3001.dat', colour: 4, position: { x: -200, y: -24, z: 0 } });
  });
  await page.getByRole('button', { name: '16 × 16 studs' }).click();
  await expect(page.locator('#baseplate-outside')).toHaveText('2 parts are not on the baseplate. Nothing was deleted; move them or choose a larger plate.');
});

test('in kids mode the bar has no Baseplate button; the panel offers only the sizes, the starter colours and No baseplate', async ({ page }) => {
  await start(page);
  await page.locator('summary[aria-label="Menu"]').click();
  await page.getByLabel('Kids mode').check();
  await expect(page.locator('html')).toHaveAttribute('data-kids', 'true');
  await page.locator('summary[aria-label="Menu"]').click();
  // the kids' bar has no Baseplate button (#138); a grown-up's choice stays, the panel still fits kids
  await expect(page.locator('#baseplate-open')).toBeHidden();
  await page.locator('#baseplate-open').evaluate((b) => b.click());
  await expect(page.locator('#baseplate-panel')).toBeVisible();
  // the six starter colours, and the plate's own colour (Light Bluish Grey) so it stays chosen
  await expect(page.locator('#baseplate-colours .swatch:not([hidden])')).toHaveCount(7);
});

test.describe('on a phone, by touch', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('sizes and colours are big enough and work with a tap', async ({ page }) => {
    await start(page);
    await action(page, 'Baseplate…');
    const swatch = page.getByRole('button', { name: 'Blue', exact: true });
    const box = await swatch.boundingBox();
    expect(box.width).toBeGreaterThanOrEqual(48);
    expect(box.height).toBeGreaterThanOrEqual(48);
    await swatch.tap();
    expect((await plate(page)).colour).toBe('0055bf');
    await page.getByRole('button', { name: '48 × 48 studs' }).tap();
    expect((await plate(page)).studs).toBe(2304);
    await axe(page);
  });
});
