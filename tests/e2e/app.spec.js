import { test, expect, ready } from './fixtures.js';

test('the page shows the brand bar, an empty 3D scene and the disclaimer', async ({ page }) => {
  await ready(page);
  await expect(page).toHaveTitle('Studbench');
  await expect(page.locator('.brand')).toContainText('Studbench');
  await expect(page.locator('#scene')).toBeVisible();
  await expect(page.locator('#no-webgl')).toBeHidden();
  await expect(page.locator('footer')).toContainText('no relation to the LEGO Group or LDraw.org');
  const info = await page.evaluate(() => ({
    frames: window.studbench.view.frames,
    children: window.studbench.view.scene.children.length,
    width: window.studbench.view.renderer.domElement.width,
  }));
  expect(info.frames).toBeGreaterThan(0);
  expect(info.children).toBe(2); // the two lights, nothing else yet
  expect(info.width).toBeGreaterThan(0);
});

test('dragging turns the camera and reset brings it back', async ({ page }) => {
  await ready(page);
  const position = () => page.evaluate(() => window.studbench.view.camera.position.toArray());
  const before = await position();
  const box = await page.locator('#scene').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 200, box.y + box.height / 2 + 50, { steps: 5 });
  await page.mouse.up();
  const after = await position();
  expect(after).not.toEqual(before);
  await page.evaluate(() => window.studbench.view.resetView());
  expect(await position()).toEqual(before);
});

test('the scene follows the size of the window', async ({ page }) => {
  await ready(page);
  const width = () => page.evaluate(() => window.studbench.view.renderer.domElement.width);
  const wide = await width();
  await page.setViewportSize({ width: 600, height: 700 });
  await expect.poll(width).toBeLessThan(wide);
  const aspect = await page.evaluate(() => window.studbench.view.camera.aspect);
  expect(aspect).toBeLessThan(1);
});

test('without WebGL the page says what to do', async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
      if (String(type).startsWith('webgl')) return null;
      return original.call(this, type, ...rest);
    };
  });
  await ready(page);
  await expect(page.locator('#no-webgl')).toBeVisible();
  await expect(page.locator('#no-webgl')).toContainText('hardware acceleration');
  await expect(page.locator('#hint')).toBeHidden();
  expect(await page.evaluate(() => window.studbench.view)).toBeNull();
});

test('a canvas that throws is treated as no WebGL', async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = function () { throw new Error('blocked'); };
  });
  await ready(page);
  await expect(page.locator('#no-webgl')).toBeVisible();
});
