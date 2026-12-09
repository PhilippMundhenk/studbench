// Groups, submodels, copy, paste, mirror and selecting several parts (#38).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, ready, axe, action, LOAD, drawn } from './fixtures.js';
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
  await expect(page.locator('html')).toHaveAttribute('data-library', 'server', LOAD);
}

const run = (page, fn, arg) => page.evaluate(fn, arg);
const selection = (page) => run(page, () => [...window.studbench.editor.state.selection].sort());
const get = (page, id) => run(page, (i) => window.studbench.editor.model.get(i), id);
const at = (page, x, y, z) => run(page, (p) => window.studbench.editor.screenPoint(p), { x, y, z });
const status = (page) => page.locator('#edit-status');
const button = (page, name) => page.getByRole('button', { name, exact: true });
// 2 x 2 bricks in a row on the plate
async function bricks(page, xs, extra = {}) {
  await run(page, ({ list, more }) => list.forEach((x) => window.studbench.editor.model.add({ part: '3003.dat', colour: 4, position: { x, y: -24, z: 0 }, ...more })), { list: xs, more: extra });
  await expect.poll(() => drawn(page), LOAD).toBe(xs.length);
}
async function click(page, point, modifiers = []) {
  const p = await at(page, ...point);
  for (const m of modifiers) await page.keyboard.down(m);
  await page.mouse.click(p.x, p.y);
  for (const m of modifiers) await page.keyboard.up(m);
}

test('Shift+click and Shift+drag select several parts; they move together, by keys and by dragging, as one undo step', async ({ page }) => {
  await start(page);
  await bricks(page, [-100, 0, 100]);
  await click(page, [-100, -24, 0]);
  expect(await selection(page)).toEqual([1]);
  await click(page, [0, -24, 0], ['Shift']);
  expect(await selection(page)).toEqual([1, 2]);
  await expect(status(page)).toHaveText('Selected: 2 parts');
  await page.keyboard.press('ArrowRight');
  expect((await get(page, 1)).position.x).toBe(-80);
  expect((await get(page, 2)).position.x).toBe(20);
  expect((await get(page, 3)).position.x).toBe(100);
  await page.keyboard.press('Control+z');
  await expect(status(page)).toHaveText('Undid moving 2 parts.');
  expect((await get(page, 2)).position.x).toBe(0);
  for (let i = 0; i < 4; i += 1) await page.keyboard.press('ArrowRight'); // the second would hit the third
  await expect(status(page)).toHaveText('Cannot move them: it overlaps another part.');
  for (let i = 0; i < 3; i += 1) await page.keyboard.press('Control+z');
  expect((await get(page, 2)).position.x).toBe(0);
  await click(page, [0, -24, 0], ['Shift']); // Shift+click again takes it away
  expect(await selection(page)).toEqual([1]);
  await click(page, [-100, -24, 0], ['Shift']);
  expect(await selection(page)).toEqual([]);

  // a box from the plate right of the parts towards the middle one selects the middle and right ones
  const from0 = await at(page, 220, 0, -60);
  const centres = await Promise.all([[-100], [0], [100]].map(([x]) => at(page, x, -12, 0)));
  const end = { x: Math.min(centres[1].x, centres[2].x) - 5, y: Math.min(centres[1].y, centres[2].y, from0.y) - 5 };
  expect(centres[0].x).toBeLessThan(end.x);
  expect(from0.y).toBeGreaterThan(Math.max(centres[1].y, centres[2].y));
  await page.keyboard.down('Shift');
  await page.mouse.move(from0.x, from0.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 4 });
  await expect(page.locator('.select-box')).toBeVisible();
  await page.mouse.up();
  await page.keyboard.up('Shift');
  await expect(page.locator('.select-box')).toBeHidden();
  expect(await selection(page)).toEqual([2, 3]);

  // dragging one selected part takes the others along
  const from = await at(page, 0, -24, 0);
  const to = await at(page, 0, 0, -80);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
  await expect(status(page)).toHaveText('Moved 2 parts.');
  expect((await get(page, 2)).position).toEqual({ x: 0, y: -24, z: -80 });
  expect((await get(page, 3)).position).toEqual({ x: 100, y: -24, z: -80 });
  expect((await get(page, 1)).position.z).toBe(0);

  // a box over empty plate selects nothing
  await page.keyboard.press('Escape');
  const a = await at(page, -280, 0, 280);
  const b = await at(page, -240, 0, 240);
  await page.keyboard.down('Shift');
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 2 });
  await page.mouse.up();
  await page.keyboard.up('Shift');
  await expect(status(page)).toHaveText('No parts in the box.');

  // Ctrl+A and Delete remove all as one step
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Delete');
  await expect(status(page)).toHaveText('Removed 3 parts.');
  await expect.poll(() => drawn(page), LOAD).toBe(0);
  await page.keyboard.press('Control+z');
  await expect.poll(() => drawn(page), LOAD).toBe(3);
  await axe(page);
});

test('group, turn, copy, paste, mirror and ungroup, with undo; groups come back after a reload (#38)', async ({ page }) => {
  await start(page);
  for (const name of ['Turn', 'Delete', 'Mirror', 'Copy', 'Paste', 'Group', 'Ungroup']) await expect(button(page, name)).toBeDisabled();
  await bricks(page, [-100, -60]);
  await run(page, () => window.studbench.editor.selectIds([1, 2]));
  await page.keyboard.press('Control+g');
  await expect(status(page)).toHaveText('Grouped 2 parts as Group 1. Save as .mpd to keep groups.');
  expect((await get(page, 2)).group).toBe('Group 1');
  await page.keyboard.press('Escape');
  await click(page, [-100, -24, 0]); // a click selects the whole group
  expect(await selection(page)).toEqual([1, 2]);
  await expect(status(page)).toHaveText('Selected: 2 parts (group Group 1)');
  await expect(button(page, 'Ungroup')).toBeEnabled();

  // turning several parts turns them around their middle
  await page.keyboard.press('r');
  await expect(status(page)).toHaveText('Turned 2 parts.');
  expect(await get(page, 1)).toMatchObject({ rotation: 1, position: { x: -80, z: 20 } });
  expect(await get(page, 2)).toMatchObject({ rotation: 1, position: { x: -80, z: -20 } });
  await page.keyboard.press('Control+z');
  expect((await get(page, 1)).position).toEqual({ x: -100, y: -24, z: 0 });

  // copy and paste: next to the originals, as a new group, selected
  await page.keyboard.press('Control+c');
  await expect(status(page)).toHaveText('Copied 2 parts. Paste puts them next to the originals.');
  await expect(button(page, 'Paste')).toBeEnabled();
  await page.keyboard.press('Control+v');
  await expect(status(page)).toHaveText('Pasted 2 parts.');
  await expect.poll(() => drawn(page), LOAD).toBe(4);
  expect(await selection(page)).toEqual([3, 4]);
  expect(await get(page, 3)).toMatchObject({ group: 'Group 1 2', position: { x: -100, y: -24, z: 40 } });
  await button(page, 'Paste').click();
  await expect.poll(() => drawn(page), LOAD).toBe(6);
  await page.keyboard.press('Control+z');
  await expect(status(page)).toHaveText('Undid pasting 2 parts.');
  await expect.poll(() => drawn(page), LOAD).toBe(4);

  // mirror: left and right swap around the middle
  await run(page, () => window.studbench.editor.selectIds([3, 4]));
  await page.keyboard.press('m');
  await expect(status(page)).toHaveText('Mirrored 2 parts.');
  expect((await get(page, 3)).position.x).toBe(-60);
  expect((await get(page, 4)).position.x).toBe(-100);
  await page.keyboard.press('Control+z');
  await expect(status(page)).toHaveText('Undid mirroring 2 parts.');
  await button(page, 'Mirror').click();
  expect((await get(page, 3)).position.x).toBe(-60);

  // ungroup and group by the buttons
  await button(page, 'Ungroup').click();
  await expect(status(page)).toHaveText('Ungrouped 2 parts.');
  expect((await get(page, 3)).group).toBeUndefined();
  await button(page, 'Group').click();
  expect((await get(page, 3)).group).toBe('Group 2');
  await button(page, 'Copy').click();
  await page.keyboard.press('Control+Shift+G');
  expect((await get(page, 4)).group).toBeUndefined();
  await page.keyboard.press('Control+z');
  expect((await get(page, 4)).group).toBe('Group 2');

  // .ldr has no groups and says so; the kept model is an .mpd, so groups come back after a reload
  await Promise.all([page.waitForEvent('download'), action(page, 'Save .ldr')]);
  await expect(status(page)).toContainText('An .ldr file has no groups');
  const [mpd] = await Promise.all([page.waitForEvent('download'), action(page, 'Save .mpd')]);
  expect(readFileSync(await mpd.path(), 'utf8')).toContain('\n0 FILE Group-1.ldr\n0 Group 1\n');
  await expect(page.locator('html')).toHaveAttribute('data-autosave', 'saved', LOAD); // the model is kept (#140)
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-library', 'server', LOAD);
  await expect.poll(() => drawn(page), LOAD).toBe(4);
  expect(await run(page, () => window.studbench.editor.model.groups)).toEqual(['Group 1', 'Group 2']);
  await axe(page);
});
