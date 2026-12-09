import { test, expect, ready, action, answer, LOAD, frames } from './fixtures.js';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FIXTURE_LIBRARY } from '../helpers/zip.js';

const camera = (page) => page.evaluate(() => {
  const { camera: c, controls } = window.studbench.view;
  return { position: c.position.toArray(), target: controls.target.toArray(), distance: c.position.distanceTo(controls.target) };
});

// the colour in the middle of the canvas, as "rrggbb"
const centrePixel = (page) => page.evaluate(() => {
  const source = window.studbench.view.renderer.domElement;
  window.studbench.view.render();
  const canvas = document.createElement('canvas');
  canvas.width = source.width;
  canvas.height = source.height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(source, 0, 0);
  const [r, g, b] = ctx.getImageData(source.width / 2, source.height / 2, 1, 1).data;
  return [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
});

test('the scene shows a 32 x 32 stud baseplate with instanced studs', async ({ page }) => {
  await ready(page);
  const plate = await page.evaluate(() => {
    const { plate: mesh, studs } = window.studbench.view.baseplate;
    const { Box3 } = window.studbench.view.THREE;
    const box = new Box3().setFromObject(mesh).union(new Box3().setFromObject(studs));
    return { studs: studs.count, min: box.min.toArray(), max: box.max.toArray() };
  });
  expect(plate.studs).toBe(1024);
  expect(plate.min[0]).toBeCloseTo(-320);
  expect(plate.max[0]).toBeCloseTo(320);
  expect(plate.min[1]).toBeCloseTo(-8);
  expect(plate.max[1]).toBeCloseTo(4); // stud tops
  expect(await centrePixel(page)).not.toBe('e8ebf0'); // the plate, not the background
});

test('the baseplate keeps the colour of the model in light and dark (#96)', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await ready(page);
  const color = () => page.evaluate(() => window.studbench.view.baseplate.material.color.getHexString());
  await expect.poll(color).toBe('a0a5a9'); // LDraw 71, Light Bluish Grey
  await page.emulateMedia({ colorScheme: 'dark' });
  await frames(page); // the theme change is drawn
  expect(await color()).toBe('a0a5a9');
});

test('the camera keys turn, move and zoom the view; Home and the button reset it', async ({ page }) => {
  await ready(page);
  const home = await camera(page);
  await page.keyboard.press('ArrowLeft');
  const turned = await camera(page);
  expect(turned.position).not.toEqual(home.position);
  expect(turned.distance).toBeCloseTo(home.distance);
  await page.keyboard.press('ArrowUp');
  expect((await camera(page)).position[1]).toBeGreaterThan(turned.position[1]);
  await page.keyboard.press('Home');
  expect(await camera(page)).toEqual(home);

  await page.keyboard.press('+');
  expect((await camera(page)).distance).toBeLessThan(home.distance);
  await page.keyboard.press('-');
  await page.keyboard.press('-');
  expect((await camera(page)).distance).toBeGreaterThan(home.distance);

  await page.keyboard.press('Shift+ArrowRight');
  const panned = await camera(page);
  expect(panned.target).not.toEqual(home.target);
  await page.getByRole('button', { name: 'Reset view' }).click();
  expect(await camera(page)).toEqual(home);

  await page.keyboard.press('a'); // not a camera key
  await page.keyboard.press('Control+ArrowLeft');
  expect(await camera(page)).toEqual(home);
});

test('the camera never goes under the baseplate', async ({ page }) => {
  await ready(page);
  for (const key of ['Shift+ArrowUp', 'Shift+ArrowDown']) {
    for (let i = 0; i < 25; i += 1) await page.keyboard.press(key);
    const c = await camera(page);
    expect(c.target[1]).toBeGreaterThanOrEqual(0);
    expect(c.position[1]).toBeGreaterThan(0);
  }
  for (let i = 0; i < 20; i += 1) await page.keyboard.press('ArrowDown');
  const low = await camera(page);
  expect(low.position[1]).toBeGreaterThan(low.target[1]);
});

test('opening a model and Reset view frame the model; an empty model shows the whole baseplate (#63)', async ({ page }) => {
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
  const home = await camera(page);
  const ldr = ['0 Small', '1 4 100 -24 100 1 0 0 0 1 0 0 0 1 3001.dat', '1 1 100 -48 100 1 0 0 0 1 0 0 0 1 3001.dat', ''].join('\n');
  await page.locator('#file-input').setInputFiles({ name: 'small.ldr', mimeType: 'text/plain', buffer: Buffer.from(ldr) });
  await expect(page.locator('#edit-status')).toContainText('Opened Small: 2 parts');
  const framed = await camera(page);
  expect(framed.distance).toBeLessThan(home.distance / 2);
  expect(framed.target[0]).toBeCloseTo(100, 0); // LDraw x stays x
  expect(framed.target[2]).toBeCloseTo(-100, 0); // LDraw z is three's -z
  // the model fills the view: both parts are on screen
  const onScreen = await page.evaluate(() => [1, 2].every((id) => {
    const p = window.studbench.editor.screenPoint(window.studbench.editor.model.get(id).position);
    const r = window.studbench.view.renderer.domElement.getBoundingClientRect();
    return p.x > r.left && p.x < r.right && p.y > r.top && p.y < r.bottom;
  }));
  expect(onScreen).toBe(true);

  await page.keyboard.press('ArrowLeft');
  await page.getByRole('button', { name: 'Reset view' }).click();
  expect(await camera(page)).toEqual(framed);
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Home');
  expect(await camera(page)).toEqual(framed);

  await action(page, 'New');
  await answer(page, true);
  await page.getByRole('button', { name: 'Reset view' }).click();
  expect(await camera(page)).toEqual(home);
});
