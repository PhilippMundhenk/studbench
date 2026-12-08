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
  await page.evaluate(() => window.studbench.editor.model.add({ part: '3001.dat', colour: 4, position: { x: 10, y: -24, z: 0 } }));
  await expect.poll(() => page.evaluate(() => window.studbench.editor.objects.size)).toBe(1);
}

const open = (page) => page.getByRole('button', { name: 'Save as PNG…' }).click();
const status = (page) => page.locator('#picture-status');
const canvasSize = (page) => page.evaluate(() => {
  const c = window.studbench.view.renderer.domElement;
  return { css: [c.clientWidth, c.clientHeight], pixels: [c.width, c.height] };
});

// the size from the PNG header and the alpha channel as the browser decodes it
async function inspect(page, download) {
  const bytes = readFileSync(await download.path());
  expect(bytes.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  const size = [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
  const alpha = await page.evaluate(async (b64) => {
    const data = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([data], { type: 'image/png' }));
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, 0, 0);
    const px = ctx.getImageData(0, 0, bitmap.width, bitmap.height).data;
    let clear = 0;
    let solid = 0;
    for (let i = 3; i < px.length; i += 4) {
      if (px[i] === 0) clear += 1;
      else if (px[i] === 255) solid += 1;
    }
    return { clear, solid };
  }, bytes.toString('base64'));
  return { size, ...alpha };
}

test('the view is saved as a plain PNG at the size on screen, and the view is left as it was', async ({ page }) => {
  await start(page);
  const before = await canvasSize(page);
  await page.locator('#model-name').fill('Test house');
  await open(page);
  await expect(page.locator('#picture-size')).toHaveText(`The picture will be about ${before.css[0]} × ${before.css[1]} pixels.`);
  await axe(page);
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save PNG' }).click()]);
  expect(download.suggestedFilename()).toBe('Test-house.png');
  const png = await inspect(page, download);
  expect(png.size).toEqual(before.css);
  expect(png.clear).toBe(0);
  expect(png.solid).toBe(before.css[0] * before.css[1]);
  await expect(status(page)).toHaveText(`Saved Test-house.png, ${before.css[0]} × ${before.css[1]} pixels.`);
  expect(await canvasSize(page)).toEqual(before);
});

test('2x is twice as large and a transparent background has no background pixels', async ({ page }) => {
  await start(page);
  const before = await canvasSize(page);
  await open(page);
  await page.getByLabel('2x (twice as sharp)').check();
  await page.getByLabel('Transparent').check();
  await expect(page.locator('#picture-size')).toContainText(`${before.css[0] * 2} × ${before.css[1] * 2}`);
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save PNG' }).click()]);
  expect(download.suggestedFilename()).toBe('model.png');
  const png = await inspect(page, download);
  expect(png.size).toEqual([before.css[0] * 2, before.css[1] * 2]);
  expect(png.clear).toBeGreaterThan(0);
  expect(png.solid).toBeGreaterThan(0);
  expect(await page.evaluate(() => window.studbench.view.scene.background !== null)).toBe(true);
  await page.getByRole('button', { name: 'Close' }).first().click();
  await expect(page.locator('#picture-panel')).toBeHidden();
});

test('a graphics card that cannot make 2x gets the largest size it can, and says so', async ({ page }) => {
  await start(page);
  await page.evaluate(() => { window.studbench.view.renderer.capabilities.maxTextureSize = 1000; });
  await open(page);
  await page.getByLabel('2x (twice as sharp)').check();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save PNG' }).click()]);
  const png = await inspect(page, download);
  expect(Math.max(...png.size)).toBeLessThanOrEqual(1000);
  await expect(status(page)).toContainText('largest size your graphics card allows');
});

test('a browser that cannot make the picture says so and the button works again', async ({ page }) => {
  await start(page);
  await page.evaluate(() => { HTMLCanvasElement.prototype.toBlob = (callback) => callback(null); });
  await open(page);
  await page.getByRole('button', { name: 'Save PNG' }).click();
  await expect(status(page)).toContainText('could not make the picture');
  await expect(page.getByRole('button', { name: 'Save PNG' })).toBeEnabled();
});
