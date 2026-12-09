import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, ready, axe } from './fixtures.js';
import { FIXTURE_LIBRARY } from '../helpers/zip.js';

// a phone: touch input, coarse pointer
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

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
  await page.evaluate(() => document.getElementById('workspace').scrollIntoView());
}

// real touch events through the browser, with any number of fingers
async function fingers(page) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  return { down: (p) => send('touchStart', p), move: (p) => send('touchMove', p), up: () => send('touchEnd', []) };
}

const editor = (page, fn, arg) => page.evaluate(fn, arg);
const at = (page, x, y, z) => editor(page, (p) => window.studbench.editor.screenPoint(p), { x, y, z });
const size = (page) => editor(page, () => window.studbench.editor.model.size);
const ghost = (page) => page.locator('#ghost-status');
const distance = (page) => editor(page, () => window.studbench.view.camera.position.distanceTo(window.studbench.view.controls.target));
const azimuth = (page) => editor(page, () => window.studbench.view.controls.getAzimuthalAngle());

async function tapUntil(button, read, wanted) {
  await expect(async () => {
    if ((await read()) !== wanted) await button.tap();
    expect(await read()).toBe(wanted);
  }).toPass({ timeout: 15000 });
}

async function startPlacing(page, part) {
  await page.locator('.part-tile', { hasText: part.replace('.dat', '') }).evaluate((tile) => tile.click());
  await expect.poll(() => editor(page, () => {
    const { state } = window.studbench.editor;
    return state.mode === 'placing' && state.ghost ? state.spec.part : '';
  })).toBe(part);
}

test('a finger places a part where it taps; a drag that starts on the ghost moves it without a jump and lifting puts it down (#136)', async ({ page }) => {
  await start(page);
  await startPlacing(page, '3020.dat');
  const touch = await fingers(page);
  // the ghost waits at the middle of the plate; a finger takes it at its foot
  const result = () => editor(page, () => window.studbench.editor.state.result.position);
  expect(await result()).toEqual({ x: 0, y: -8, z: 0 });
  const p = await at(page, 0, 0, 0);
  await touch.down([[p.x, p.y]]);
  await touch.move([[p.x + 12, p.y]]); // just past the slop: the ghost has not jumped
  const moved = await result();
  expect(Math.abs(moved.x) + Math.abs(moved.z)).toBeLessThanOrEqual(20);
  expect(await size(page)).toBe(0); // not yet
  // further on it rises above the finger, so the finger does not hide it
  const q = await at(page, 100, 0, 40);
  for (let i = 1; i <= 6; i += 1) await touch.move([[p.x + 12 + ((q.x - p.x - 12) * i) / 6, p.y + ((q.y - p.y) * i) / 6]]);
  await expect(ghost(page)).toHaveText('fits here');
  const lifted = await result();
  const shown = await at(page, lifted.x, 0, lifted.z);
  expect(shown.y).toBeLessThan(q.y - 30);
  await touch.up();
  await expect.poll(() => size(page)).toBe(1);
  expect(await editor(page, () => window.studbench.editor.model.get(1).position)).toEqual(lifted);
  // a plain tap puts the next one right under the finger
  const r = await at(page, -100, 0, 60);
  await touch.down([[r.x, r.y]]);
  await touch.up();
  await expect.poll(() => size(page)).toBe(2);
  expect(await editor(page, () => window.studbench.editor.model.get(2).position)).toEqual({ x: -100, y: -8, z: 60 });
});

test('a finger moves a selected part by dragging it, and the Turn button turns it', async ({ page }) => {
  await start(page);
  await editor(page, () => window.studbench.editor.model.add({ part: '3001.dat', colour: 4, position: { x: 0, y: -24, z: 0 } }));
  await expect.poll(() => editor(page, () => window.studbench.editor.objects.size)).toBe(1);
  const touch = await fingers(page);
  // the finger takes the part at its foot: the part keeps that grab offset, so its foot follows the finger (#136)
  const from = await at(page, 0, 0, 0);
  // a tap selects it first (#132): only a selected part moves under a finger
  await touch.down([[from.x, from.y]]);
  await touch.up();
  await expect.poll(() => editor(page, () => window.studbench.editor.state.selected)).toBe(1);
  await touch.down([[from.x, from.y]]);
  const to = await at(page, 100, 0, 0);
  await touch.move([[from.x + 5, from.y + 5]]);
  await touch.move([[to.x, to.y]]);
  await expect(ghost(page)).toHaveText('fits here');
  await touch.up();
  await expect.poll(() => editor(page, () => window.studbench.editor.model.get(1).position.x)).toBe(100);
  // a tap right after the scripted fingers may be swallowed: tap again until the state shows it worked
  await tapUntil(page.locator('#rotate-part'), () => editor(page, () => window.studbench.editor.model.get(1).rotation), 1);
  await tapUntil(page.locator('#delete-part'), () => size(page), 0);
  await tapUntil(page.locator('#undo'), () => size(page), 1);
});

const target = (page) => editor(page, () => window.studbench.view.controls.target.toArray());

test('two fingers pinch to zoom, pan when they move together and turn the view with a twist; a second finger cancels a placing gesture', async ({ page }) => {
  await start(page);
  const touch = await fingers(page);
  const view = await page.locator('#scene').boundingBox();
  const y = view.y + view.height / 2;
  const before = await distance(page);
  await touch.down([[150, y], [250, y]]);
  for (let i = 1; i <= 5; i += 1) await touch.move([[150 - i * 10, y], [250 + i * 10, y]]);
  await touch.up();
  await expect.poll(() => distance(page)).toBeLessThan(before);

  // together: a pan; the view keeps its angle
  const turned = await azimuth(page);
  const t0 = await target(page);
  await touch.down([[150, y], [250, y]]);
  for (let i = 1; i <= 5; i += 1) await touch.move([[150 + i * 15, y], [250 + i * 15, y]]);
  await touch.up();
  await expect.poll(() => target(page)).not.toEqual(t0);
  expect(await azimuth(page)).toBeCloseTo(turned, 3);

  // a twist turns the view
  await touch.down([[150, y], [250, y]]);
  for (let i = 1; i <= 6; i += 1) {
    const a = (i * Math.PI) / 12;
    await touch.move([[200 - 50 * Math.cos(a), y - 50 * Math.sin(a)], [200 + 50 * Math.cos(a), y + 50 * Math.sin(a)]]);
  }
  await touch.up();
  await expect.poll(() => azimuth(page)).not.toBeCloseTo(turned, 2);

  // one finger orbits too, from where it passed the slop on (no jump); on a spot of the view nothing covers
  const once = await azimuth(page);
  const free = await page.evaluate(() => {
    const r = document.getElementById('scene').getBoundingClientRect();
    for (let y = r.bottom - 30; y > r.top; y -= 20) for (let x = r.left + 30; x < r.right - 90; x += 20) {
      if (y < innerHeight && [0, 60].every((dx) => document.elementFromPoint(x + dx, y)?.id === 'scene')) return { x, y };
    }
    return null;
  });
  expect(free, 'a free spot on the view').not.toBe(null);
  await touch.down([[free.x, free.y]]);
  await touch.move([[free.x + 8, free.y]]); // within the slop: nothing turns
  expect(await azimuth(page)).toBe(once);
  await touch.move([[free.x + 60, free.y]]);
  await touch.up();
  await expect.poll(() => azimuth(page)).not.toBeCloseTo(once, 2);

  await startPlacing(page, '3020.dat');
  const p = await at(page, 0, 0, 0);
  await touch.down([[p.x, p.y]]);
  await touch.down([[p.x, p.y], [p.x + 80, p.y]]); // the second finger
  await touch.move([[p.x - 20, p.y], [p.x + 100, p.y]]);
  await touch.up();
  expect(await size(page)).toBe(0);

  await editor(page, () => window.studbench.editor.endGhost());
  // a second finger while a part is dragged puts the drag off: the part stays where it was
  await editor(page, () => window.studbench.editor.model.add({ part: '3001.dat', colour: 4, position: { x: 0, y: -24, z: 0 } }));
  await expect.poll(() => editor(page, () => window.studbench.editor.objects.size)).toBe(1);
  const part = await at(page, 0, -24, 0);
  await touch.down([[part.x, part.y]]);
  await touch.up();
  await expect.poll(() => editor(page, () => window.studbench.editor.state.selected)).toBe(1);
  await touch.down([[part.x, part.y]]);
  await touch.move([[part.x + 30, part.y]]);
  await expect.poll(() => editor(page, () => window.studbench.editor.state.mode)).toBe('dragging');
  await touch.down([[part.x, part.y], [part.x + 80, part.y]]);
  await touch.up();
  expect(await editor(page, () => window.studbench.editor.state.mode)).toBe('idle');
  expect(await editor(page, () => window.studbench.editor.model.get(1).position.x)).toBe(0);
});

test('on a phone the build buttons are big, wrap above the view in the page (nothing covers the palette) and the page is axe clean', async ({ page }) => {
  await start(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  const view = await page.locator('#workspace').boundingBox();
  for (const name of ['Undo', 'Redo', 'Turn', 'Delete', 'Group', 'Ungroup', 'Add part']) {
    const button = page.getByRole('button', { name, exact: true });
    const box = await button.boundingBox();
    expect(box.width, `${name} width`).toBeGreaterThanOrEqual(44);
    expect(box.height, `${name} height`).toBeGreaterThanOrEqual(44);
    expect(box.x + box.width, `${name} is not cut off (#101)`).toBeLessThanOrEqual(390);
    expect(box.y + box.height, `${name} is above the view`).toBeLessThanOrEqual(view.y);
    expect(await button.evaluate((b) => getComputedStyle(b.closest('#build-bar')).position), 'in the page, not fixed over it').toBe('static');
  }
  const tile = await page.locator('.part-tile').first().boundingBox();
  expect(tile.height).toBeGreaterThanOrEqual(100);
  await expect(page.locator('#hint')).toBeHidden();
  await axe(page);
});
