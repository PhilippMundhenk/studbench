// Picking by the part's shape (#174), with real touch on a tablet and a phone, kids and grown-up: a tap
// on a door that hangs in its frame selects the door (not the frame, whose box covers it), a tap on the
// frame's side selects the frame, a second tap on the same spot picks the next part under the finger
// (door, frame, door) and lights up the outline; a tyre on a rim behaves the same. A mouse click picks
// by the shape too.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, ready, frames, LOAD, drawn } from './fixtures.js';
import { FIXTURE_LIBRARY } from '../helpers/zip.js';

const INDEX = [
  '3001.dat\tBrick  2 x  4\t\tPart',
  '60596.dat\tDoor  1 x  4 x  6 Frame\t\tPart',
  '60623.dat\tDoor  1 x  4 x  6 with 4 Panes and Stud Handle\t\tPart',
  '4624.dat\tWheel Rim  6.4 x  8\t\tPart',
  '3641.dat\tTyre  6/ 50 x  8 Offset Tread\t\tPart',
].join('\n');
const KIDS = JSON.stringify({ active: 'p1', list: [{ id: 'main', name: 'Family', kids: false }, { id: 'p1', name: 'Mia', kids: true }] });

// a door in its frame (as #153 hangs it) and a tyre on a rim, turned along X
const DOOR = [{ part: '60596.dat', colour: 15, position: { x: 0, y: -144, z: 10 } }, { part: '60623.dat', colour: 4, position: { x: -32, y: -144, z: 15 } }];
const WHEEL = [{ part: '4624.dat', colour: 15, position: { x: 0, y: -40, z: 0 }, rotation: 1 }, { part: '3641.dat', colour: 0, position: { x: 0, y: -40, z: 0 }, rotation: 1 }];

async function start(page, kids) {
  await page.route('**/ldraw/**', (route) => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname.replace(/^\/ldraw\//, ''));
    if (path === 'studbench-parts.tsv') return route.fulfill({ status: 200, contentType: 'text/tab-separated-values', body: INDEX });
    try {
      return route.fulfill({ status: 200, contentType: 'text/plain', body: readFileSync(join(FIXTURE_LIBRARY, path)) });
    } catch {
      return route.fulfill({ status: 404, body: 'Not found' });
    }
  });
  if (kids) await page.addInitScript((k) => { if (!localStorage.getItem('studbench.profiles')) localStorage.setItem('studbench.profiles', k); }, KIDS);
  await ready(page);
  await expect(page.locator('html')).toHaveAttribute('data-library', 'server', LOAD);
  if (kids) await expect(page.locator('html')).toHaveAttribute('data-kids', 'true');
}

// real touch events through the browser
async function fingers(page) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  return { async tap(x, y) { await send('touchStart', [[x, y]]); await send('touchEnd', []); await frames(page, 2); } };
}

const run = (page, fn, arg) => page.evaluate(fn, arg);
const selection = (page) => run(page, () => [...window.studbench.editor.state.selection]);
const flashes = (page) => run(page, () => window.studbench.editor.state.flashes);
const onView = (page, point) => page.evaluate((p) => document.elementFromPoint(p.x, p.y)?.id === 'scene', point);
const idOf = (page, part) => run(page, (p) => window.studbench.editor.model.parts.find((q) => q.part === p).id, part);
/** Waits until the double-tap window after the tap before is over (a second tap then is a new tap). */
const afterDoubleTap = async (page) => {
  const t0 = await run(page, () => performance.now());
  await page.waitForFunction((t) => performance.now() - t > 400, t0);
};

/**
 * Builds `parts` alone, framed in the home view and turned to look at `centre` (LDraw), so the parts
 * are in the middle of the view (on a phone the home view shows the model's middle, the parts sheet
 * covers the view's bottom), nothing selected.
 */
async function build(page, parts, centre, closer = 1) {
  await run(page, (list) => {
    const { editor } = window.studbench;
    editor.model.clear();
    for (const p of list) editor.model.add(p);
  }, parts);
  await expect.poll(() => drawn(page), LOAD).toBe(parts.length);
  await run(page, (c) => {
    const { view, editor } = window.studbench;
    // a still wheel counts as the user's first touch: the view no longer frames itself again when
    // the page's layout settles (#136), so the points worked out below stay where the parts are
    view.renderer.domElement.dispatchEvent(new WheelEvent('wheel', { deltaY: 0 }));
    view.resetView();
    const target = new view.THREE.Vector3(c.x, -c.y, -c.z); // LDraw to three.js
    view.camera.position.add(target.clone().sub(view.controls.target));
    view.controls.target.copy(target);
    view.camera.position.sub(target).multiplyScalar(c.closer).add(target);
    view.controls.update();
    editor.select(null);
  }, { ...centre, closer });
  await frames(page, 2);
}

/**
 * The screen point of `centre` moved by `half` along `axis` towards the camera (LDraw units): a point
 * on the face the camera sees.
 */
const facing = (page, centre, axis, half, more = {}) => run(page, ({ c, a, h, m }) => {
  const cam = window.studbench.view.camera.position;
  const camera = { x: cam.x, y: -cam.y, z: -cam.z }; // three.js to LDraw
  const p = { x: c.x + (m.x ?? 0), y: c.y + (m.y ?? 0), z: c.z + (m.z ?? 0) };
  p[a] += Math.sign(camera[a] - c[a]) * h;
  return window.studbench.editor.screenPoint(p);
}, { c: centre, a: axis, h: half, m: more });

/** The axle of the wheel: the LDraw axis along which the rim is 16 LDU deep. */
const axle = (page, id) => run(page, (i) => {
  const { editor, view } = window.studbench;
  const size = new view.THREE.Box3().setFromObject(editor.objects.get(i)).getSize(new view.THREE.Vector3());
  return Math.abs(size.x - 16) < 1 ? 'x' : 'z';
}, id);

/**
 * A point on the face (as facing()) that nothing covers, moved by one of `offsets` ({ x, y, z } LDU):
 * on a phone the context bar may cover the selection (#137), so the finger goes beside it. Null when
 * every one is covered.
 */
async function freeOn(page, centre, axis, half, offsets) {
  for (const more of offsets) {
    const point = await facing(page, centre, axis, half, more);
    if (await onView(page, point)) return point;
  }
  return null;
}
const grid = (a, as, b, bs) => as.flatMap((u) => bs.map((v) => ({ [a]: u, [b]: v })));
const DOOR_FACE = grid('x', [0, -15, 15, -24], 'y', [0, -30, 30, -50, 50]);

/**
 * A tap at `point`, checked right before it (#206): nothing covers the view there and the finger
 * finds part `on` (the part on top; a second tap on the same spot then cycles to the next one).
 */
async function tapOn(page, touch, point, on) {
  const top = await page.evaluate((p) => { const e = document.elementFromPoint(p.x, p.y); return e ? e.id || e.className : 'outside the screen'; }, point);
  expect(top, `nothing covers the view at ${Math.round(point.x)}, ${Math.round(point.y)}`).toBe('scene');
  expect(await run(page, (p) => window.studbench.editor.pickPart(p.x, p.y), point), `the finger at ${Math.round(point.x)}, ${Math.round(point.y)} is on the expected part`).toBe(on);
  await touch.tap(point.x, point.y);
}

const SCREENS = { tablet: [820, 1180], phone: [390, 844] };

for (const [screen, [width, height]] of Object.entries(SCREENS)) {
  test.describe(`picking by the shape by touch on a ${screen}`, () => {
    test.use({ viewport: { width, height }, hasTouch: true });

    for (const kids of [false, true]) {
      test(`${kids ? 'kids' : 'grown-ups'}: the door in its frame, the frame's side, a second tap cycles; a tyre on a rim the same`, async ({ page }) => {
        test.setTimeout(90000);
        await start(page, kids);
        const touch = await fingers(page);
        await page.evaluate(() => document.getElementById('workspace').scrollIntoView({ block: 'center' }));

        // a door in its frame: the door is picked, not the frame whose box covers it
        await build(page, DOOR, { x: 0, y: -74, z: 10 });
        const frame = await idOf(page, '60596.dat');
        const door = await idOf(page, '60623.dat');
        const doorCentre = { x: 0, y: -74, z: 15 };
        await tapOn(page, touch, await facing(page, doorCentre, 'z', 2), door);
        await expect.poll(() => selection(page)).toEqual([door]);

        // a second tap on the same spot: the frame, lit up for a moment; a third: the door again
        // (the spot is one beside the door's context bar; the first tap there keeps the door)
        const spot = await freeOn(page, doorCentre, 'z', 2, DOOR_FACE.slice(1)); // not where the first tap was
        expect(spot, 'a free spot on the door').not.toBeNull();
        await afterDoubleTap(page);
        await tapOn(page, touch, spot, door);
        await expect.poll(() => selection(page)).toEqual([door]);
        const before = await flashes(page);
        await afterDoubleTap(page);
        await tapOn(page, touch, spot, door);
        await expect.poll(() => selection(page)).toEqual([frame]);
        expect(await flashes(page)).toBe(before + 1);
        await afterDoubleTap(page);
        if (await onView(page, spot)) {
          await tapOn(page, touch, spot, door);
          await expect.poll(() => selection(page)).toEqual([door]);
          expect(await flashes(page)).toBe(before + 2);
        } else {
          // the frame's bar covers the spot now: a tap elsewhere on the door picks the door
          await tapOn(page, touch, await freeOn(page, doorCentre, 'z', 2, DOOR_FACE), door);
          await expect.poll(() => selection(page)).toEqual([door]);
        }

        // the frame's side: the frame
        await run(page, () => window.studbench.editor.select(null));
        await tapOn(page, touch, await facing(page, { x: 37, y: -74, z: 10 }, 'z', 10), frame);
        await expect.poll(() => selection(page)).toEqual([frame]);

        // a tyre on a rim: the hub is the rim, the tread the tyre; a second tap on the hub, the tyre
        await build(page, WHEEL, { x: 0, y: -40, z: 0 }, 0.5);
        const rim = await idOf(page, '4624.dat');
        const tyre = await idOf(page, '3641.dat');
        const axis = await axle(page, rim);
        const wheel = { x: 0, y: -40, z: 0 };
        await tapOn(page, touch, await facing(page, wheel, axis, 8), rim);
        await expect.poll(() => selection(page)).toEqual([rim]);
        const hub = await freeOn(page, wheel, axis, 8, grid(axis === 'x' ? 'z' : 'x', [0, -4, 4], 'y', [0, -4, 4]).slice(1));
        expect(hub, 'a free spot on the hub').not.toBeNull();
        await afterDoubleTap(page);
        await tapOn(page, touch, hub, rim);
        await expect.poll(() => selection(page)).toEqual([rim]);
        await afterDoubleTap(page);
        await tapOn(page, touch, hub, rim);
        await expect.poll(() => selection(page)).toEqual([tyre]);
        await run(page, () => window.studbench.editor.select(null));
        await tapOn(page, touch, await facing(page, { x: 0, y: -40, z: 0 }, axis, 8, { y: -13 }), tyre);
        await expect.poll(() => selection(page)).toEqual([tyre]);
      });
    }
  });
}

test.describe('picking by the shape with a mouse', () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test('a click on the door in its frame selects the door, on the frame the frame', async ({ page }) => {
    await start(page, false);
    await page.evaluate(() => document.getElementById('workspace').scrollIntoView({ block: 'center' }));
    await build(page, DOOR, { x: 0, y: -74, z: 10 });
    const door = await idOf(page, '60623.dat');
    const frame = await idOf(page, '60596.dat');
    const onDoor = await facing(page, { x: 0, y: -74, z: 15 }, 'z', 2);
    expect(await onView(page, onDoor)).toBe(true);
    await page.mouse.click(onDoor.x, onDoor.y);
    await expect.poll(() => selection(page)).toEqual([door]);
    const side = await facing(page, { x: 37, y: -74, z: 10 }, 'z', 10);
    await page.mouse.click(side.x, side.y);
    await expect.poll(() => selection(page)).toEqual([frame]);
  });
});
