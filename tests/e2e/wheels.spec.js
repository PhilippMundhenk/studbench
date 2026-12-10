// Wheels (#160), by touch on a tablet: place a plate with wheel pins, choose a rim and tap near a pin (it
// snaps, green), tap a tyre onto the rim; the stability check finds nothing floating; saving and
// opening again keeps every position.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, ready, action, answer, LOAD, drawn } from './fixtures.js';
import { FIXTURE_LIBRARY } from '../helpers/zip.js';

// the fixture library's plate with wheel pins (4600, built from wpin2.dat), rim (4624) and tyre (3641)
const INDEX = [
  '3001.dat\tBrick  2 x  4\t\tPart',
  '4600.dat\tPlate  2 x  2 with 2 Wheel Pins\t\tPart',
  '4624.dat\tWheel Rim  6.4 x  8\t\tPart',
  '3641.dat\tTyre  6/ 50 x  8 Offset Tread\t\tPart',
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

// real touch events through the browser
async function fingers(page) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  return { async tap(x, y) { await send('touchStart', [[x, y]]); await send('touchEnd', []); } };
}

const run = (page, fn, arg) => page.evaluate(fn, arg);
const at = (page, p) => run(page, (q) => window.studbench.editor.screenPoint(q), p);
const size = (page) => run(page, () => window.studbench.editor.model.size);
const mode = (page) => run(page, () => window.studbench.editor.state.mode);
const parts = (page) => run(page, () => window.studbench.editor.model.parts.map(({ part, position, rotation }) => ({ part, position, rotation })));
const onView = (page, point) => page.evaluate((p) => document.elementFromPoint(p.x, p.y)?.id === 'scene', point);

async function tapUntil(button, read, wanted) {
  await expect(async () => {
    if (JSON.stringify(await read()) !== JSON.stringify(wanted)) await button.tap();
    expect(await read()).toEqual(wanted);
  }).toPass({ timeout: 15000 });
}
async function tapViewUntil(page, touch, point, read, wanted) {
  expect(await onView(page, point), 'nothing covers the view there').toBe(true);
  await expect(async () => {
    if (JSON.stringify(await read()) !== JSON.stringify(wanted)) await touch.tap(point.x, point.y);
    expect(await read()).toEqual(wanted);
  }).toPass({ timeout: 15000 });
}
async function choose(page, part, words) {
  await page.getByLabel('Search').fill(words);
  await page.locator(`.part-tile[data-part="${part}"]`).first().tap();
  await expect.poll(() => run(page, () => {
    const { state } = window.studbench.editor;
    return state.mode === 'placing' && state.ghost ? state.spec.part : '';
  }), LOAD).toBe(part);
  await expect.poll(() => run(page, (p) => window.studbench.editor.connectors.get(p)?.length, part), LOAD).toBeGreaterThan(0);
}

test.describe('wheels by touch on a tablet', () => {
  test.use({ viewport: { width: 820, height: 1180 }, hasTouch: true });

  test('a rim snaps onto a wheel pin, a tyre onto the rim; nothing floats; saving keeps them', async ({ page }) => {
    test.setTimeout(90000);
    await start(page);
    const touch = await fingers(page);
    await page.evaluate(() => document.getElementById('workspace').scrollIntoView({ block: 'center' }));

    // the plate with wheel pins goes on the baseplate
    await choose(page, '4600.dat', 'wheel pins');
    await tapViewUntil(page, touch, await at(page, { x: 0, y: 0, z: 0 }), () => size(page), 1);
    const plate = (await parts(page))[0].position;
    const pin = { x: plate.x + 28, y: plate.y + 5, z: plate.z }; // the middle of the right wheel pin
    await tapUntil(page.locator('#place-done'), () => mode(page), 'idle');

    // a rim: a tap near the pin puts it on the pin, turned along it
    await choose(page, '4624.dat', 'rim');
    await tapViewUntil(page, touch, await at(page, { x: pin.x + 4, y: pin.y, z: pin.z }), () => size(page), 2);
    expect((await parts(page))[1]).toEqual({ part: '4624.dat', position: pin, rotation: 1 });
    await tapUntil(page.locator('#place-done'), () => mode(page), 'idle');

    // a tyre: a tap on the rim puts it around the rim, facing the same way
    await choose(page, '3641.dat', 'tyre');
    await tapViewUntil(page, touch, await at(page, { x: pin.x + 6, y: pin.y - 4, z: pin.z }), () => size(page), 3);
    expect((await parts(page))[2]).toEqual({ part: '3641.dat', position: pin, rotation: 1 });
    await tapUntil(page.locator('#place-done'), () => mode(page), 'idle');
    expect(await run(page, () => window.studbench.editor.joints())).toEqual([{ a: 1, b: 2 }, { a: 2, b: 3 }]);

    // the stability check: the rim hangs on the pin and the tyre on the rim, nothing floats
    await action(page, 'Check stability');
    await expect(page.locator('#stability-panel')).toBeVisible();
    await expect(page.locator('#stability-list button[data-kind="floats"]')).toHaveCount(0);
    await page.locator('#stability-close').tap();

    // saved and opened again, every part is where it was
    const before = await parts(page);
    const [download] = await Promise.all([page.waitForEvent('download'), action(page, 'Save .ldr')]);
    const text = readFileSync(await download.path(), 'utf8');
    await action(page, 'New');
    await answer(page, true);
    await expect.poll(() => drawn(page), LOAD).toBe(0);
    await page.locator('#file-input').setInputFiles({ name: 'wheels.ldr', mimeType: 'text/plain', buffer: Buffer.from(text) });
    await expect.poll(() => drawn(page), LOAD).toBe(3);
    expect(await parts(page)).toEqual(before);
  });
});
