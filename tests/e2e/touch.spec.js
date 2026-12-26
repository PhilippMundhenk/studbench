import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, atLeast, ready, axe, LOAD, drawn, frames } from './fixtures.js';
import { FIXTURE_LIBRARY } from '../helpers/zip.js';
import { SWIPE_REST_MS } from '../../public/js/touch.js';
const rest = (page) => page.evaluate((ms) => new Promise((done) => { setTimeout(done, ms); }), SWIPE_REST_MS + 50); // a finger that aims rests before it lifts; a swipe does not (#240)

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
  await expect(page.locator('html')).toHaveAttribute('data-library', 'server', LOAD);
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
  }), LOAD).toBe(part);
}

const ghostShown = (page) => editor(page, () => !!window.studbench.editor.state.ghost?.visible);

test('press to aim, lift to place (#211): the ghost shows at the finger at once, follows it, and lifting puts the part there; off the view nothing goes down', async ({ page }) => {
  await start(page);
  await startPlacing(page, '3020.dat');
  const touch = await fingers(page);
  await editor(page, () => window.studbench.view.pauseFollow()); // the view stays put here (following: follow.spec.js, #219)
  const result = () => editor(page, () => window.studbench.editor.state.result.position);
  const turned = await azimuth(page);
  // a finger comes down: the ghost is right under it at once, and nothing is placed yet
  const p = await at(page, -60, 0, 40);
  await touch.down([[p.x, p.y]]);
  await expect.poll(result).toEqual({ x: -60, y: -8, z: 40 });
  expect(await ghostShown(page)).toBe(true);
  expect(await size(page)).toBe(0);
  // it follows the finger; one finger never turns the view while placing
  const q = await at(page, 100, 0, 60);
  for (let i = 1; i <= 6; i += 1) await touch.move([[p.x + ((q.x - p.x) * i) / 6, p.y + ((q.y - p.y) * i) / 6]]);
  await expect.poll(result).toEqual({ x: 100, y: -8, z: 60 });
  await expect(ghost(page)).toHaveText('fits here');
  expect(await size(page)).toBe(0);
  expect(await azimuth(page)).toBe(turned);
  // lifting puts it down there, and no ghost is left inside the new part
  await rest(page);
  await touch.up();
  await expect.poll(() => size(page)).toBe(1);
  expect(await editor(page, () => window.studbench.editor.model.get(1).position)).toEqual({ x: 100, y: -8, z: 60 });
  await expect.poll(() => ghostShown(page)).toBe(false);
  await expect(ghost(page)).toHaveText('');
  expect(await editor(page, () => window.studbench.editor.state.mode)).toBe('placing');
  // a plain tap puts the next one right under the finger (once the view stopped following, #219)
  await expect.poll(() => editor(page, () => window.studbench.view.gliding)).toBe(false);
  const r = await at(page, -100, 0, 60);
  await touch.down([[r.x, r.y]]);
  await touch.up();
  await expect.poll(() => size(page)).toBe(2);
  expect(await editor(page, () => window.studbench.editor.model.get(2).position)).toEqual({ x: -100, y: -8, z: 60 });
  // a finger that slides off the view onto the parts takes the aim back: the ghost goes, nothing is placed
  await expect.poll(() => editor(page, () => window.studbench.view.gliding)).toBe(false);
  const s = await at(page, 0, 0, -40);
  const sheet = await page.locator('#palette').boundingBox();
  const off = { x: sheet.x + sheet.width / 2, y: sheet.y + Math.min(40, sheet.height / 2) };
  await touch.down([[s.x, s.y]]);
  await expect.poll(() => ghostShown(page)).toBe(true);
  for (let i = 1; i <= 6; i += 1) await touch.move([[s.x + ((off.x - s.x) * i) / 6, s.y + ((off.y - s.y) * i) / 6]]);
  await expect.poll(() => ghostShown(page)).toBe(false);
  await touch.up();
  await expect.poll(() => editor(page, () => window.studbench.editor.state.press)).toBe(null);
  expect(await size(page)).toBe(2);
  expect(await editor(page, () => window.studbench.editor.state.mode)).toBe('placing');
});

test('the view turns by its knob while placing (#211): a drag on it turns the view round and up, a tap turns it a step; nothing is placed', async ({ page }) => {
  await start(page);
  await startPlacing(page, '3020.dat');
  const touch = await fingers(page);
  const knob = page.locator('#turn-view');
  await expect(knob).toBeVisible();
  const box = await knob.boundingBox();
  atLeast(Math.min(box.width, box.height), 48, 'the knob');
  const polar = () => editor(page, () => window.studbench.view.controls.getPolarAngle());
  const [a0, p0] = [await azimuth(page), await polar()];
  const c = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await touch.down([[c.x, c.y]]);
  for (let i = 1; i <= 6; i += 1) await touch.move([[c.x - i * 12, c.y + i * 6]]);
  await touch.up();
  await expect.poll(() => azimuth(page)).not.toBeCloseTo(a0, 2);
  expect(await polar()).not.toBeCloseTo(p0, 2);
  expect(await size(page)).toBe(0);
  expect(await editor(page, () => window.studbench.editor.state.mode)).toBe('placing');
  // a tap turns it a step (about 22.5°)
  const a1 = await azimuth(page);
  await knob.tap();
  await expect.poll(async () => Math.abs((await azimuth(page)) - a1)).toBeGreaterThan(0.3);
  expect(await size(page)).toBe(0);
});

test('a tile dragged from the palette into the view is placed where the finger lifts (#211); a swipe up the list still scrolls', async ({ page }) => {
  await start(page);
  const touch = await fingers(page);
  const tile = page.locator('.part-tile', { hasText: '3020' }).first();
  await tile.scrollIntoViewIfNeeded();
  const t = await tile.boundingBox();
  const from = { x: t.x + t.width / 2, y: t.y + t.height / 2 };
  const to = await at(page, 40, 0, -20);
  expect(await page.evaluate((q) => document.elementFromPoint(q.x, q.y)?.id, to)).toBe('scene');
  // a quick swipe up the list is a scroll, not a drag of the part: nothing starts
  // (sent together, so a slow runner does not stretch it past PICKUP_MS into a hold)
  const swipe = [touch.down([[from.x, from.y]])];
  for (let i = 1; i <= 4; i += 1) swipe.push(touch.move([[from.x, from.y - i * 8]]));
  swipe.push(touch.up());
  await Promise.all(swipe);
  await expect.poll(() => editor(page, () => window.studbench.editor.state.mode)).toBe('idle');
  await tile.scrollIntoViewIfNeeded();
  const back = await tile.boundingBox();
  Object.assign(from, { x: back.x + back.width / 2, y: back.y + back.height / 2 });
  // sideways first (the list keeps a sideways finger), then up into the view
  await touch.down([[from.x, from.y]]);
  await touch.move([[from.x + 20, from.y]]);
  await touch.move([[from.x + 40, from.y - 4]]);
  await expect.poll(() => editor(page, () => window.studbench.editor.state.mode), LOAD).toBe('placing');
  for (let i = 1; i <= 8; i += 1) await touch.move([[from.x + 40 + ((to.x - from.x - 40) * i) / 8, from.y - 4 + ((to.y - from.y + 4) * i) / 8]]);
  await expect.poll(() => editor(page, () => window.studbench.editor.state.result?.position)).toEqual({ x: 40, y: -8, z: -20 });
  expect(await size(page)).toBe(0);
  await touch.up();
  await expect.poll(() => size(page)).toBe(1);
  expect(await editor(page, () => window.studbench.editor.model.get(1))).toMatchObject({ part: '3020.dat', position: { x: 40, y: -8, z: -20 } });
  await expect.poll(() => ghostShown(page)).toBe(false);
  // dragged back onto the palette before lifting: nothing more goes down
  await touch.down([[from.x, from.y]]);
  await touch.move([[from.x + 20, from.y]]);
  await touch.move([[from.x + 40, from.y]]);
  await touch.move([[from.x - 10, from.y]]);
  await touch.up();
  await expect.poll(() => ghostShown(page)).toBe(false);
  expect(await size(page)).toBe(1);
  expect(await editor(page, () => window.studbench.editor.state.mode)).toBe('placing');
});

test('a finger moves a selected part by dragging it, and the Turn button turns it', async ({ page }) => {
  await start(page);
  await editor(page, () => window.studbench.editor.model.add({ part: '3001.dat', colour: 4, position: { x: 0, y: -24, z: 0 } }));
  await expect.poll(() => drawn(page), LOAD).toBe(1);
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
  // on touch Turn is on the handles at the part (#212; in the context bar when they have no room) and
  // Delete in the context bar (#215); the build bar keeps Undo, Redo and +
  await expect(page.locator('#rotate-part')).toBeHidden();
  await expect(page.locator('#delete-part')).toBeHidden();
  await tapUntil(page.locator('#handles:not([hidden]) [data-handle="turn"], #touch-bar:not([hidden]) [data-action="rotate"]:not([hidden])'), () => editor(page, () => window.studbench.editor.model.get(1).rotation), 1);
  await tapUntil(page.locator('#touch-bar [data-action="remove"]'), () => size(page), 0);
  await tapUntil(page.locator('#undo'), () => size(page), 1);
});

test('on touch the context bar holds the actions in one row; "…" shows Tip, Copy, Mirror, Group and the rest (#215)', async ({ page }) => {
  await start(page);
  await editor(page, () => {
    const { model } = window.studbench.editor;
    model.add({ part: '3001.dat', colour: 4, position: { x: 0, y: -24, z: 0 } });
    model.add({ part: '3001.dat', colour: 1, position: { x: 100, y: -24, z: 0 } });
  });
  await expect.poll(() => drawn(page), LOAD).toBe(2);
  // the build bar keeps Undo, Redo and + (and its hide arrow); the rest is in the context bar
  const tools = await page.locator('#build-bar .tool:visible').evaluateAll((els) => els.map((e) => e.id));
  expect(tools).toEqual(['undo', 'redo', 'add-part', 'toolbar-hide']);
  const touch = await fingers(page);
  const p = await at(page, 0, -24, 0);
  await touch.down([[p.x, p.y]]);
  await touch.up();
  const bar = (action) => page.locator(`#touch-bar [data-action="${action}"]`);
  const part = (id) => editor(page, (i) => window.studbench.editor.model.get(i), id);
  await expect(page.locator('#touch-bar')).toBeVisible();
  await frames(page, 2);
  if (await page.locator('#handles').isVisible()) {
    // with the handles beside the part (#212) they hold Turn, Tip, and Mirror, Group, Ungroup behind
    // their own "…": the bar keeps the rest in one row (more where one row would cover a part, #237)
    expect(await page.locator('#touch-bar').getAttribute('data-show')).toBe('paint copy undo remove more done');
    const row = await page.locator('#touch-bar .touch-button:visible').evaluateAll((els) => new Set(els.map((e) => Math.round(e.getBoundingClientRect().top))).size);
    expect(row, 'one row, or a few where one row would cover a part (#237)').toBeLessThanOrEqual(3);
    await page.locator('#handles [data-handle="tip"]').tap();
    await expect.poll(async () => (await part(1)).tilt ?? 0).not.toBe(0);
    await bar('undo').tap();
    await expect.poll(async () => (await part(1)).tilt ?? 0).toBe(0);
    await editor(page, () => window.studbench.editor.selectIds([1, 2], 1));
    // the two parts may leave the handles no room beside them: then the bar has these behind its "…"
    const menu = async (action) => {
      await frames(page, 2);
      if (await page.locator('#handles').isVisible()) {
        if (!(await page.locator('#handles-menu').isVisible())) await page.locator('#handles [data-handle="more"]').tap();
        await page.locator(`#handles-menu [data-action="${action}"]`).tap();
        return;
      }
      if (!(await bar(action).isVisible())) await bar('extra').tap();
      await bar(action).tap();
    };
    await menu('mirror');
    await expect.poll(async () => (await part(1)).position.x).not.toBe(0);
    await menu('group');
    await expect.poll(async () => Boolean((await part(1)).group && (await part(1)).group === (await part(2)).group)).toBe(true);
    await menu('ungroup');
    await expect.poll(async () => (await part(1)).group ?? null).toBeNull();
    if (await bar('extra').getAttribute('aria-pressed') === 'true') await bar('extra').tap();
    // without the handles the moves come first in the bar (#237): Done may wait behind "…"
    if (!(await bar('done').isVisible())) await bar('extra').tap();
    await bar('done').tap();
    await expect(page.locator('#touch-bar')).toBeHidden();
    await expect(page.locator('#handles')).toBeHidden();
    await page.locator('#add-part').tap();
    await expect(page.locator('#edit-status')).toContainText('tap where it goes');
    await expect(page.locator('#rotate-part')).toBeVisible();
    return;
  }
  // no room for the handles: one row of the most used actions, the moves first (#237), and "…"
  await expect(bar('extra')).toBeVisible();
  const shown = (await page.locator('#touch-bar').getAttribute('data-show')).split(' ');
  expect(shown.slice(0, 4)).toEqual(['left', 'away', 'toward', 'right']);
  expect(shown.at(-1)).toBe('extra');
  const row = await page.locator('#touch-bar .touch-button:visible').evaluateAll((els) => new Set(els.map((e) => Math.round(e.getBoundingClientRect().top))).size);
  expect(row, 'one row').toBe(1);
  await bar('extra').tap();
  await expect(bar('extra')).toHaveAttribute('aria-pressed', 'true');
  for (const action of ['tip', 'undo', 'mirror', 'group', 'ungroup']) await expect(bar(action)).toBeVisible();
  await bar('tip').tap();
  await expect.poll(async () => (await part(1)).tilt ?? 0).not.toBe(0);
  await expect(bar('undo')).toBeEnabled();
  await bar('undo').tap();
  await expect.poll(async () => (await part(1)).tilt ?? 0).toBe(0);
  // Mirror, Group and Ungroup act on both selected parts
  await editor(page, () => window.studbench.editor.selectIds([1, 2], 1));
  await expect(bar('mirror')).toBeVisible(); // "…" stays open while something is selected
  await bar('mirror').tap();
  await expect.poll(async () => (await part(1)).position.x).not.toBe(0);
  await bar('group').tap();
  await expect.poll(async () => Boolean((await part(1)).group && (await part(1)).group === (await part(2)).group)).toBe(true);
  await bar('ungroup').tap();
  await expect.poll(async () => (await part(1)).group ?? null).toBeNull();
  // "…" again closes it; nothing selected: the bar goes, and "…" starts closed for the next selection
  await bar('extra').tap();
  await expect(bar('mirror')).toBeHidden();
  await bar('done').tap();
  await expect(page.locator('#touch-bar')).toBeHidden();
  await touch.down([[p.x, p.y]]);
  await touch.up();
  await expect(bar('extra')).toHaveAttribute('aria-pressed', 'false');
  await expect(bar('tip')).toBeHidden();
  await bar('done').tap();
  // placing on touch: the status line speaks of taps, Turn is back in the build bar for the ghost
  await page.locator('#add-part').tap();
  await expect(page.locator('#edit-status')).toContainText('tap where it goes');
  await expect(page.locator('#rotate-part')).toBeVisible();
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
  expect(await ghostShown(page), 'a second finger takes the aim back (#211)').toBe(false);

  await editor(page, () => window.studbench.editor.endGhost());
  // a second finger while a part is dragged puts the drag off: the part stays where it was
  await editor(page, () => window.studbench.editor.model.add({ part: '3001.dat', colour: 4, position: { x: 0, y: -24, z: 0 } }));
  await expect.poll(() => drawn(page), LOAD).toBe(1);
  const part = await at(page, 0, -24, 0);
  await touch.down([[part.x, part.y]]);
  await touch.up();
  await expect.poll(() => editor(page, () => window.studbench.editor.state.selected)).toBe(1);
  // a point of the part the bar and the handles leave free (the view is close: they may lie over its top, #237)
  const grip = await editor(page, () => {
    const { editor: ed } = window.studbench;
    for (const [dx, dy, dz] of [[0, 0, 0], [0, 12, 0], [-30, 0, 0], [30, 0, 0], [0, 0, -10], [0, 0, 10], [-30, 12, 0], [30, 12, 0]]) {
      const q = ed.screenPoint({ x: dx, y: -24 + dy, z: dz });
      if (document.elementFromPoint(q.x, q.y)?.id === 'scene' && ed.pickPart(q.x, q.y) === 1) return q;
    }
    return null;
  });
  expect(grip, 'a free point on the selected part').not.toBeNull();
  Object.assign(part, grip);
  await touch.down([[part.x, part.y]]);
  await touch.move([[part.x + 30, part.y]]);
  await expect.poll(() => editor(page, () => window.studbench.editor.state.mode)).toBe('dragging');
  await touch.down([[part.x, part.y], [part.x + 80, part.y]]);
  await touch.up();
  expect(await editor(page, () => window.studbench.editor.state.mode)).toBe('idle');
  expect(await editor(page, () => window.studbench.editor.model.get(1).position.x)).toBe(0);
});

test('on a phone the build buttons are big, float over the bottom of the view (never over the parts) and the page is axe clean', async ({ page }) => {
  await start(page);
  const view = await page.locator('#workspace').boundingBox();
  const parts = await page.locator('#palette').boundingBox();
  for (const name of ['Undo', 'Redo', 'Add part']) { // on touch Turn, Delete, Group … are in the context bar (#215)
    const button = page.getByRole('button', { name, exact: true });
    const box = await button.boundingBox();
    atLeast(box.width, 48, `${name} width`); // #139: 48 px for fingers
    atLeast(box.height, 48, `${name} height`);
    expect(box.x + box.width, `${name} is not cut off (#101)`).toBeLessThanOrEqual(390);
    expect(box.y, `${name} is over the view`).toBeGreaterThanOrEqual(view.y);
    expect(box.y + box.height, `${name} is above the parts (#137)`).toBeLessThanOrEqual(parts.y);
  }
  const tile = await page.locator('.part-tile').first().boundingBox();
  expect(tile.height).toBeGreaterThanOrEqual(100);
  await expect(page.locator('#hint')).toBeHidden();
  await axe(page);
});
