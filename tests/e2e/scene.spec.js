import { test, expect, ready } from './fixtures.js';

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
    const group = window.studbench.view.scene.getObjectByName('baseplate');
    const studs = group.children.find((c) => c.isInstancedMesh);
    const box = new window.studbench.view.THREE.Box3().setFromObject(group);
    return { studs: studs.count, min: box.min.toArray(), max: box.max.toArray() };
  });
  expect(plate.studs).toBe(1024);
  expect(plate.min[0]).toBeCloseTo(-320);
  expect(plate.max[0]).toBeCloseTo(320);
  expect(plate.min[1]).toBeCloseTo(-8);
  expect(plate.max[1]).toBeCloseTo(4); // stud tops
  expect(await centrePixel(page)).not.toBe('e8ebf0'); // the plate, not the background
});

test('the baseplate colour follows light and dark', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await ready(page);
  const color = () => page.evaluate(() => window.studbench.view.baseplate.material.color.getHexString());
  expect(await color()).toBe('a0a5a9');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect.poll(color).toBe('4a4f57');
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
