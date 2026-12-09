import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, ready, LOAD, drawn } from './fixtures.js';
import { FIXTURE_LIBRARY } from '../helpers/zip.js';

// the fixture parts library at ldraw/ (3001, 3003, 3020, 3023 and a stud)
async function start(page, { library = true } = {}) {
  if (library) {
    await page.route('**/ldraw/**', (route) => {
      const path = decodeURIComponent(new URL(route.request().url()).pathname.replace(/^\/ldraw\//, ''));
      try {
        return route.fulfill({ status: 200, contentType: 'text/plain', body: readFileSync(join(FIXTURE_LIBRARY, path)) });
      } catch {
        return route.fulfill({ status: 404, body: 'Not found' });
      }
    });
  }
  await ready(page);
  await expect(page.locator('html')).toHaveAttribute('data-library', library ? 'server' : 'none', LOAD);
}

const editor = (page, fn, arg) => page.evaluate(fn, arg);
const parts = (page) => editor(page, () => window.studbench.editor.model.parts);
const mode = (page) => editor(page, () => window.studbench.editor.state.mode);
// the screen point of an LDraw point (x, y, z); y = 0 is the baseplate's top, -24 a brick's top
const at = (page, x, y, z) => editor(page, (p) => window.studbench.editor.screenPoint(p), { x, y, z });
async function hover(page, x, y, z) {
  const p = await at(page, x, y, z);
  await page.mouse.move(p.x, p.y, { steps: 2 });
  return p;
}
async function clickAt(page, x, y, z) {
  const p = await hover(page, x, y, z);
  await page.mouse.down();
  await page.mouse.up();
  return p;
}
const status = (page) => page.locator('#edit-status');
// presses Add part and waits until the chosen part follows the pointer (it loads first)
async function addPart(page) {
  const part = await editor(page, () => window.studbench.palette.part);
  await page.getByRole('button', { name: 'Add part' }).click();
  await expect.poll(() => editor(page, () => {
    const { state } = window.studbench.editor;
    return state.mode === 'placing' && state.ghost ? state.spec.part : '';
  }), LOAD).toBe(part);
}
// picks a part in the palette, which starts placing it (waits until the ghost follows the pointer)
async function choose(page, part) {
  await page.locator(`.part-tile[data-part="${part}"]`).click();
  await expect.poll(() => editor(page, () => {
    const { state } = window.studbench.editor;
    return state.mode === 'placing' && state.ghost ? state.spec.part : '';
  }), { ...LOAD, message: `placing ${part}` }).toBe(part);
}
const ghost = (page) => page.locator('#ghost-status');

test('a part is placed with a ghost that shows where it fits, stacks on studs and never overlaps', async ({ page }) => {
  await start(page);
  await choose(page, '3001.dat');
  await page.locator('#colour-select').selectOption({ label: 'Red' });
  await addPart(page);
  await hover(page, 5, 0, 5);
  await expect(ghost(page)).toHaveText('fits here');
  expect(await editor(page, () => window.studbench.editor.state.ghost.visible)).toBe(true);
  await clickAt(page, 5, 0, 5);
  await expect.poll(() => drawn(page), LOAD).toBe(1);
  expect(await parts(page)).toEqual([{ id: 1, part: '3001.dat', colour: 4, position: { x: 0, y: -24, z: 0 }, rotation: 0 }]);
  await expect(status(page)).toHaveText('Placed Brick 2 x 4, Red.');

  // half on the first brick: red, and a click does nothing
  await hover(page, 0, 0, -25);
  await expect(ghost(page)).toHaveText('cannot go here: it overlaps another part');
  expect(await editor(page, () => window.studbench.editor.state.ghost.getObjectByProperty('isMesh', true).material.color.getHexString())).toBe('c62828');
  await clickAt(page, 0, 0, -25);
  await expect(status(page)).toContainText('cannot go here: it overlaps another part');
  expect((await parts(page)).length).toBe(1);

  // over the edge of the baseplate
  await hover(page, 300, 0, 0);
  await expect(ghost(page)).toHaveText('cannot go here: outside the baseplate');

  // on top of the first brick
  await clickAt(page, 0, -24, 0);
  await expect.poll(() => drawn(page), LOAD).toBe(2);
  expect((await parts(page))[1].position).toEqual({ x: 0, y: -48, z: 0 });
  await expect(page.locator('#parts-count')).toHaveText('2');
  await page.locator('#parts-list summary').click();
  await expect(page.locator('#parts-items')).toHaveText('2 × Brick 2 x 4, Red');

  // pointing at the sky changes nothing; Esc stops placing
  const box = await page.locator('#scene').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + 5);
  await page.mouse.down();
  await page.mouse.up();
  expect((await parts(page)).length).toBe(2);
  await page.keyboard.press('Escape');
  expect(await mode(page)).toBe('idle');
  expect(await editor(page, () => window.studbench.editor.state.ghost)).toBeNull();
});

test('keys place, move, turn and delete parts; the camera keys work again when nothing is selected', async ({ page }) => {
  await start(page);
  await addPart(page); // Brick 2 x 4, Red at the centre
  await page.keyboard.press('Enter');
  await expect.poll(() => drawn(page), LOAD).toBe(1);

  await choose(page, '3023.dat');
  await page.locator('#colour-select').selectOption({ label: 'Blue' });
  await addPart(page);
  await page.keyboard.press('Enter'); // on the brick's place: refused
  await expect(status(page)).toContainText('cannot go here');
  for (let i = 0; i < 3; i += 1) await page.keyboard.press('ArrowDown');
  await page.keyboard.press('r');
  await page.keyboard.press('Enter');
  await expect.poll(() => drawn(page), LOAD).toBe(2);
  expect((await parts(page))[1]).toEqual({ id: 2, part: '3023.dat', colour: 1, position: { x: 10, y: -8, z: 60 }, rotation: 1 });
  await page.keyboard.press('Escape');

  // select the plate with a click, then move and turn it with keys
  await clickAt(page, 10, -8, 60);
  await expect(status(page)).toHaveText('Selected: Plate 1 x 2, Blue');
  await expect(page.getByRole('button', { name: 'Turn' })).toBeEnabled();
  const plate = () => editor(page, () => window.studbench.editor.model.get(2));
  await page.keyboard.press('ArrowLeft');
  expect((await plate()).position).toEqual({ x: -10, y: -8, z: 60 });
  await page.keyboard.press('ArrowUp');
  expect((await plate()).position).toEqual({ x: -10, y: -8, z: 40 });
  await page.keyboard.press('ArrowUp'); // into the brick
  await expect(status(page)).toHaveText('Cannot move it: it overlaps another part.');
  expect((await plate()).position.z).toBe(40);
  await page.keyboard.press('R');
  expect(await plate()).toMatchObject({ rotation: 2, position: { x: 0, y: -8, z: 50 } });
  await page.getByRole('button', { name: 'Turn' }).click();
  expect(await plate()).toMatchObject({ rotation: 3, position: { x: 10, y: -8, z: 60 } });
  expect(await editor(page, () => window.studbench.editor.objects.get(2).rotation.y)).toBeCloseTo((3 * Math.PI) / 2);

  // a turn that would hit another part is refused
  await editor(page, () => {
    const { model, select } = window.studbench.editor;
    model.add({ part: '3001.dat', colour: 14, position: { x: 0, y: -24, z: -40 } });
    select(1);
  });
  await expect.poll(() => drawn(page), LOAD).toBe(3);
  await page.keyboard.press('r');
  await expect(status(page)).toHaveText('Cannot turn it: it overlaps another part.');

  await page.keyboard.press('Delete');
  await expect.poll(() => drawn(page), LOAD).toBe(2);
  await expect(status(page)).toHaveText('Removed Brick 2 x 4, Red.');
  await expect(page.getByRole('button', { name: 'Delete' })).toBeDisabled();
  await editor(page, () => window.studbench.editor.select(2));
  await page.getByRole('button', { name: 'Delete' }).click();
  await expect.poll(() => drawn(page), LOAD).toBe(1);

  // with nothing selected, the arrows turn the camera again
  await page.keyboard.press('Escape'); // nothing selected, nothing to stop
  const camera = () => editor(page, () => window.studbench.view.camera.position.toArray());
  const before = await camera();
  await page.keyboard.press('ArrowLeft');
  expect(await camera()).not.toEqual(before);
  await page.keyboard.press('Shift+ArrowLeft'); // pans, also with a selection
  await editor(page, () => window.studbench.editor.select(3));
  await page.keyboard.press('Control+ArrowLeft'); // neither the editor's nor the camera's
  await page.keyboard.press('x'); // not an editor key
  await page.keyboard.press('Backspace');
  await expect.poll(() => drawn(page), LOAD).toBe(0);
});

test('dragging moves a part; a drop where it does not fit puts it back', async ({ page }) => {
  await start(page);
  await editor(page, () => {
    const { model } = window.studbench.editor;
    model.add({ part: '3001.dat', colour: 4, position: { x: 0, y: -24, z: 0 } });
  });
  await choose(page, '3023.dat');
  await addPart(page);
  await clickAt(page, 100, 0, -95);
  await page.keyboard.press('Escape');
  await expect.poll(() => drawn(page), LOAD).toBe(2);
  const plate = () => editor(page, () => window.studbench.editor.model.parts.find((p) => p.part === '3023.dat'));
  const start1 = (await plate()).position;

  const camera = () => editor(page, () => window.studbench.view.camera.position.toArray());
  const before = await camera();
  await hover(page, start1.x, start1.y, start1.z);
  await page.mouse.down();
  await hover(page, 60, 0, -100);
  await expect(ghost(page)).toHaveText('fits here');
  await hover(page, -100, 0, -55);
  await page.mouse.up();
  expect((await plate()).position).toEqual({ x: -100, y: -8, z: -50 });
  expect(await camera()).toEqual(before); // the view did not turn
  expect(await mode(page)).toBe('idle');

  // over the edge of the baseplate: refused, it stays
  const now = (await plate()).position;
  await hover(page, now.x, now.y, now.z);
  await page.mouse.down();
  await hover(page, 315, 0, 0);
  await page.mouse.up();
  await expect(status(page)).toHaveText('Cannot move it there: outside the baseplate.');
  expect((await plate()).position).toEqual(now);
  expect(await editor(page, () => [...window.studbench.editor.objects.values()].every((o) => o.visible))).toBe(true);

  // a click on the baseplate clears the selection; a plain click on a part only selects it
  await clickAt(page, 200, 0, 200);
  expect(await editor(page, () => window.studbench.editor.state.selected)).toBeNull();
  await clickAt(page, now.x, now.y, now.z);
  expect(await editor(page, () => window.studbench.editor.state.selected)).not.toBeNull();
  expect((await plate()).position).toEqual(now);
});

test('parts missing from the library and a missing library are explained', async ({ page }) => {
  await start(page);
  await page.locator('.part-tile[data-part="3005.dat"]').click();
  await expect(status(page)).toContainText('Part 3005.dat is not in the parts library');
  await expect(status(page)).toHaveAttribute('data-state', 'error');
  expect(await mode(page)).toBe('idle');
});

test('without a parts library, adding a part says how to get one', async ({ page }) => {
  await start(page, { library: false });
  await page.locator('#library-panel').evaluate((el) => { el.hidden = true; });
  await page.getByRole('button', { name: 'Add part' }).click();
  await expect(status(page)).toHaveText('There is no parts library yet. Get it from the menu first.');
});

test('clearing the model removes every part from the view', async ({ page }) => {
  await start(page);
  await editor(page, () => {
    const { model, select } = window.studbench.editor;
    model.add({ part: '3001.dat', colour: 4, position: { x: 0, y: -24, z: 0 } });
    model.add({ part: '3001.dat', colour: 4, position: { x: 100, y: -24, z: 0 } });
    select(1);
  });
  await expect.poll(() => drawn(page), LOAD).toBe(2);
  await editor(page, () => window.studbench.editor.model.clear());
  expect(await drawn(page)).toBe(0);
  expect(await editor(page, () => window.studbench.editor.state.selected)).toBeNull();
  await expect(page.locator('#parts-count')).toHaveText('0');
});
