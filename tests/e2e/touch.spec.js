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

test('a finger places a part: it shows above the finger, moves with it and is put down when the finger lifts', async ({ page }) => {
  await start(page);
  await startPlacing(page, '3020.dat');
  const touch = await fingers(page);
  const p = await at(page, 0, 0, 0);
  await touch.down([[p.x, p.y + 56]]); // the part shows 56 px above the finger
  await expect(ghost(page)).toHaveText('fits here');
  const q = await at(page, 100, 0, 40);
  await touch.move([[q.x, q.y + 56]]);
  await expect.poll(() => editor(page, () => window.studbench.editor.state.result.position.x)).toBe(100);
  expect(await size(page)).toBe(0); // not yet
  await touch.up();
  await expect.poll(() => size(page)).toBe(1);
  expect(await editor(page, () => window.studbench.editor.model.get(1).position)).toEqual({ x: 100, y: -8, z: 40 });
});

test('a finger moves a selected part by dragging it, and the Turn button turns it', async ({ page }) => {
  await start(page);
  await editor(page, () => window.studbench.editor.model.add({ part: '3001.dat', colour: 4, position: { x: 0, y: -24, z: 0 } }));
  await expect.poll(() => editor(page, () => window.studbench.editor.objects.size)).toBe(1);
  const touch = await fingers(page);
  const from = await at(page, 0, -24, 0);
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

test('two fingers pinch to zoom and orbit; a second finger cancels a placing gesture', async ({ page }) => {
  await start(page);
  const touch = await fingers(page);
  const before = await distance(page);
  const y = 300;
  await touch.down([[150, y], [250, y]]);
  for (let i = 1; i <= 5; i += 1) await touch.move([[150 - i * 10, y], [250 + i * 10, y]]);
  await touch.up();
  await expect.poll(() => distance(page)).toBeLessThan(before);

  const turned = await azimuth(page);
  await touch.down([[150, y], [250, y]]);
  for (let i = 1; i <= 5; i += 1) await touch.move([[150 + i * 15, y], [250 + i * 15, y]]);
  await touch.up();
  await expect.poll(() => azimuth(page)).not.toBeCloseTo(turned, 2);

  await startPlacing(page, '3020.dat');
  const p = await at(page, 0, 0, 0);
  await touch.down([[p.x, p.y + 56]]);
  await expect(ghost(page)).toHaveText('fits here');
  await touch.down([[p.x, p.y + 56], [p.x + 80, p.y + 56]]); // the second finger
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
