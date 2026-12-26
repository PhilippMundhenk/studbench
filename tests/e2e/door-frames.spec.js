// Doors snap into their frames (#153), by touch on a tablet: place a frame, choose the matching door,
// tap on the frame and the door hangs in it; Turn swings it open (45, 90 degrees) and shut; a door
// with no frame shows red and cannot be placed; saving and opening again keeps it where it was.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, ready, action, answer, LOAD, drawn } from './fixtures.js';
import { FIXTURE_LIBRARY } from '../helpers/zip.js';

// the fixture library's door frame 1 x 4 x 6 (60596) and door (60623): hand-made stand-ins
const INDEX = [
  '3001.dat\tBrick  2 x  4\t\tPart',
  '60596.dat\tDoor  1 x  4 x  6 Frame\t\tPart',
  '60623.dat\tDoor  1 x  4 x  6 with 4 Panes and Stud Handle\t\tPart',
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
const at = (page, x, y, z) => run(page, (p) => window.studbench.editor.screenPoint(p), { x, y, z });
const size = (page) => run(page, () => window.studbench.editor.model.size);
const mode = (page) => run(page, () => window.studbench.editor.state.mode);
const selection = (page) => run(page, () => [...window.studbench.editor.state.selection]);
const parts = (page) => run(page, () => window.studbench.editor.model.parts.map(({ part, position, rotation, swing }) => ({ part, position, rotation, ...(swing ? { swing } : {}) })));
const door = async (page) => (await parts(page)).find((p) => p.part === '60623.dat');
const onView = (page, point) => page.evaluate((p) => document.elementFromPoint(p.x, p.y)?.id === 'scene', point);
const ghost = (page) => page.locator('#ghost-status');

const picked = (page, point) => run(page, (q) => window.studbench.editor.pickPart(q.x, q.y), point);

/**
 * One tap on a button, then waits for what it does (#200): no second tap. A tap that came too early
 * would hide a bug; the waits are on the app's own state.
 */
async function tapOnce(button, read, wanted) {
  await button.tap();
  await expect.poll(read, LOAD).toEqual(wanted);
}
/**
 * One tap on the view at `point`, checked right before the tap: nothing covers the view there and
 * the finger finds part `on` (null: no part, the baseplate); then waits for `read` to give `wanted`.
 */
async function tapView(page, touch, point, on, read, wanted) {
  expect(await onView(page, point), 'nothing covers the view there').toBe(true);
  expect(await picked(page, point), `the finger at ${Math.round(point.x)}, ${Math.round(point.y)} is on the expected part`).toBe(on);
  await touch.tap(point.x, point.y);
  await expect.poll(read, LOAD).toEqual(wanted);
}
async function choose(page, part) {
  await page.getByLabel('Search').fill('door');
  await page.locator(`.part-tile[data-part="${part}"]`).first().tap();
  await expect.poll(() => run(page, () => {
    const { state } = window.studbench.editor;
    return state.mode === 'placing' && state.ghost ? state.spec.part : '';
  }), LOAD).toBe(part);
  await expect.poll(() => run(page, (p) => window.studbench.editor.connectors.get(p)?.length, part), LOAD).toBeGreaterThan(0);
}

test.describe('doors in frames by touch on a tablet', () => {
  test.use({ viewport: { width: 820, height: 1180 }, hasTouch: true });

  test('a door snaps into its frame, Turn swings it open and shut, without a frame it is red, saving keeps it', async ({ page }) => {
    test.setTimeout(90000);
    await start(page);
    const touch = await fingers(page);
    await page.evaluate(() => document.getElementById('workspace').scrollIntoView({ block: 'center' }));

    // the frame goes on the baseplate
    await choose(page, '60596.dat');
    await tapView(page, touch, await at(page, 0, 0, 10), null, () => size(page), 1);
    expect(await parts(page)).toEqual([{ part: '60596.dat', position: { x: 0, y: -144, z: 10 }, rotation: 0 }]);
    await tapOnce(page.locator('#place-done'), () => mode(page), 'idle');
    expect(await drawn(page)).toBe(1);
    const frame = await run(page, () => window.studbench.editor.model.parts[0].id);

    // the door: a tap on the frame's left post hangs it on that post's hinge holes
    await choose(page, '60623.dat');
    await tapView(page, touch, await at(page, -36, -144, 10), frame, () => size(page), 2);
    expect(await door(page)).toEqual({ part: '60623.dat', position: { x: -32, y: -144, z: 15 }, rotation: 0 });

    // a door with no frame near it would float: red, and a tap places nothing
    const free = await at(page, -140, 0, 10);
    expect(await onView(page, free)).toBe(true);
    await touch.tap(free.x, free.y);
    await expect(ghost(page)).toHaveAttribute('data-state', 'error');
    await expect(ghost(page)).toContainText('frame');
    expect(await size(page)).toBe(2);
    await tapOnce(page.locator('#place-done'), () => mode(page), 'idle');
    await drawn(page);

    // Turn opens the door: 45 degrees, 90 degrees, then shut again; the hinge stays in the frame
    const id = await run(page, () => window.studbench.editor.model.parts.find((p) => p.part === '60623.dat').id);
    // a tap on the door selects the door, not the frame whose box covers it (#174)
    await tapView(page, touch, await at(page, 0, -74, 13), id, () => selection(page), [id]);
    // on touch Turn is on the handles beside the door (#212); in the context bar only when they have no room (#215)
    const turn = page.locator('#handles:not([hidden]) [data-handle="turn"], #touch-bar:not([hidden]) [data-action="rotate"]:not([hidden])');
    await expect(turn).toBeVisible();
    await tapOnce(turn, () => door(page), { part: '60623.dat', position: { x: -32, y: -144, z: 15 }, rotation: 3, swing: 45 });
    await tapOnce(turn, () => door(page), { part: '60623.dat', position: { x: -32, y: -144, z: 15 }, rotation: 3 });
    await tapOnce(turn, () => door(page), { part: '60623.dat', position: { x: -32, y: -144, z: 15 }, rotation: 0 });
    await tapOnce(turn, () => door(page), { part: '60623.dat', position: { x: -32, y: -144, z: 15 }, rotation: 3, swing: 45 });

    // saved and opened again, the half open door is where it was
    const before = await parts(page);
    const [download] = await Promise.all([page.waitForEvent('download'), action(page, 'Save .ldr')]);
    const text = readFileSync(await download.path(), 'utf8');
    expect(text).toMatch(/^1 \d+ -32 -144 15 0\.7071 0 -0\.7071 0 1 0 0\.7071 0 0\.7071 60623\.dat$/m);
    await action(page, 'New');
    await answer(page, true);
    await expect.poll(() => drawn(page), LOAD).toBe(0);
    await page.locator('#file-input').setInputFiles({ name: 'door.ldr', mimeType: 'text/plain', buffer: Buffer.from(text) });
    await expect.poll(() => drawn(page), LOAD).toBe(2);
    expect(await parts(page)).toEqual(before);
    await expect(page.locator('#file-report')).toBeHidden();
  });
});
