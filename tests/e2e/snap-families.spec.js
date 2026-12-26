// Every family of connections end to end (#201): one scenario per family, run once with a mouse on a
// desktop and once by real touch on a tablet. Pick the part, point at the target, it snaps (the ghost says
// so), it is placed exactly, Turn does the family's turn, Delete takes it away and Undo brings it back.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, ready, frames, LOAD, drawn } from './fixtures.js';
import { FIXTURE_LIBRARY } from '../helpers/zip.js';

const NAMES = {
  '3001.dat': 'Brick  2 x  4', '3023.dat': 'Plate  1 x  2', '3794b.dat': 'Plate  1 x  2 with Groove with 1 Centre Stud',
  '87087.dat': 'Brick  1 x  1 with Stud on 1 Side', '3070b.dat': 'Tile  1 x  1 with Groove',
  '3700.dat': 'Technic Brick  1 x  2 with Hole', '3704.dat': 'Technic Axle  2',
  '3937.dat': 'Hinge  1 x  2 Base', '3938.dat': 'Hinge  1 x  2 Top', '3680.dat': 'Turntable  2 x  2 Plate Base', '3679.dat': 'Turntable  2 x  2 Plate Top',
  '6019.dat': 'Plate  1 x  1 with Clip Horizontal', '87994.dat': 'Bar  3L',
  '3184.dat': 'Plate  1 x  4 with Towball', '3183a.dat': 'Plate  1 x  4 with Towball Socket Long with  2 Slots',
  '60596.dat': 'Door  1 x  4 x  6 Frame', '60623.dat': 'Door  1 x  4 x  6 with 4 Panes',
  '4600.dat': 'Plate  2 x  2 with 2 Wheel Pins', '4624.dat': 'Wheel Rim  6.4 x  8',
  '973.dat': 'Minifig Torso', '3626c.dat': 'Minifig Head with Hollow Stud',
};
const INDEX = Object.entries(NAMES).map(([part, name]) => `${part}\t${name}\t\tPart`).join('\n');

// a scenario: what stands there, the part to place and where to point, what it gives; `turn` the presses of
// Turn and what they give, while placing (mouse) and for the placed, selected part (touch) where the family
// turns that way; `check` instead of an exact result where the side of a hole depends on the view
const SCENARIOS = [
  { family: 'studs', setup: [['3001.dat', 0, -24, 0]], part: '3023.dat', at: [0, -24, 10], ghost: 'fits here', result: { position: { x: 0, y: -32, z: 10 }, rotation: 0 } },
  { family: 'studs: jumper', setup: [['3794b.dat', 60, -8, 10]], part: '3023.dat', at: [64, -8, 10], ghost: 'fits here', result: { position: { x: 70, y: -16, z: 10 }, rotation: 0 } },
  { family: 'side studs', setup: [['87087.dat', 10, -24, 10]], part: '3070b.dat', at: [10, -14, 0], result: { position: { x: 10, y: -14, z: -8 }, rotation: 0, tilt: 2 },
    turn: { presses: 1, placing: { position: { x: 10, y: -14, z: -8 }, rotation: 0, tilt: 3 } } },
  { family: 'Technic', setup: [['3700.dat', 0, -24, 0]], part: '3704.dat', at: [0, -14, -10],
    check: (p) => p.position.x === 0 && p.position.y === -14 && Math.abs(p.position.z) === 10 && p.rotation % 2 === 1 },
  { family: 'hinges', setup: [['3937.dat', 0, -24, 0]], part: '3938.dat', at: [1, -14, 0], result: { position: { x: 0, y: -24, z: 0 }, rotation: 0 },
    turn: { presses: 2, placing: { position: { x: 0, y: -21.071, z: -7.071 }, rotation: 0, bend: 45 }, selected: { position: { x: 0, y: -21.071, z: -7.071 }, rotation: 0, bend: 45 } } },
  { family: 'hinges: turntable', setup: [['3680.dat', 100, -8, 0]], part: '3679.dat', at: [101, -8, 0], result: { position: { x: 100, y: -8, z: 0 }, rotation: 0 },
    turn: { presses: 1, placing: { position: { x: 100, y: -8, z: 0 }, rotation: 0, swing: 15 }, selected: { position: { x: 100, y: -8, z: 0 }, rotation: 0, swing: 15 } } },
  { family: 'bars and clips', setup: [['6019.dat', 0, -8, 10]], part: '87994.dat', at: [1, -6, -10], result: { position: { x: -30, y: -6, z: -10 }, rotation: 1, tilt: 2 },
    turn: { presses: 1, placing: { position: { x: 30, y: -6, z: -10 }, rotation: 3, tilt: 2 } } },
  { family: 'ball joints', setup: [['3184.dat', 0, -8, 10]], part: '3183a.dat', at: [0, -4, -18], result: { position: { x: 0, y: -8, z: -40.5 }, rotation: 2 },
    turn: { presses: 1, placing: { position: { x: -8.61, y: -8, z: -38.787 }, rotation: 2, swing: 22.5 }, selected: { position: { x: -8.61, y: -8, z: -38.787 }, rotation: 2, swing: 22.5 } } },
  { family: 'doors and windows', setup: [['60596.dat', 0, -144, 10]], part: '60623.dat', at: [-36, -144, 10], result: { position: { x: -32, y: -144, z: 15 }, rotation: 0 },
    turn: { presses: 1, placing: { position: { x: -32, y: -144, z: 15 }, rotation: 3, swing: 45 }, selected: { position: { x: -32, y: -144, z: 15 }, rotation: 3, swing: 45 } } },
  { family: 'wheels', setup: [['4600.dat', 0, -8, 10]], part: '4624.dat', at: [32, -3, 10], result: { position: { x: 28, y: -3, z: 10 }, rotation: 1 } },
  { family: 'minifigures', setup: [['973.dat', 0, -72, 10]], part: '3626c.dat', at: [0, -76, 10], result: { position: { x: 0, y: -96, z: 10 }, rotation: 0 } },
];

async function start(page) {
  await page.route('**/ldraw/**', (route) => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname.replace(/^\/ldraw\//, ''));
    if (path === 'studbench-parts.tsv') return route.fulfill({ status: 200, contentType: 'text/tab-separated-values', body: INDEX });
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
const size = (page) => run(page, () => window.studbench.editor.model.size);
/** The placed part as the scenario states it: position and turn, and swing, tilt, bend when set. */
const shape = (p) => p && ({ position: p.position, rotation: p.rotation ?? 0, ...(p.swing ? { swing: p.swing } : {}), ...(p.tilt ? { tilt: p.tilt } : {}), ...(p.bend ? { bend: p.bend } : {}) });
const last = (page) => run(page, () => window.studbench.editor.model.parts.at(-1));
const ghostResult = (page) => run(page, () => window.studbench.editor.state.result);
const screen = (page, [x, y, z]) => run(page, (q) => window.studbench.editor.screenPoint(q), { x, y, z });
const fitsOf = (s, p) => (s.check ? s.check(p) : JSON.stringify(shape(p)) === JSON.stringify(shape(s.result)));

async function setUp(page, s) {
  await run(page, (list) => list.forEach(([part, x, y, z]) => window.studbench.editor.model.add({ part, colour: 7, position: { x, y, z } })), s.setup);
  await expect.poll(() => drawn(page), LOAD).toBe(s.setup.length);
  // the parts' files are read: their connectors and studs
  await expect.poll(() => run(page, (parts) => parts.every((p) => window.studbench.editor.connectors.has(p) && window.studbench.editor.sizes.has(p)), s.setup.map(([p]) => p)), LOAD).toBe(true);
}
async function waitPlacing(page, part) {
  await expect.poll(() => run(page, () => {
    const { state } = window.studbench.editor;
    return state.mode === 'placing' && state.ghost ? state.spec.part : '';
  }), LOAD).toBe(part);
  await expect.poll(() => run(page, (p) => window.studbench.editor.connectors.has(p) && window.studbench.editor.sizes.has(p), part), LOAD).toBe(true);
}

test.describe('every family with a mouse on a desktop', () => {
  for (const s of SCENARIOS) {
    test(`${s.family}: snaps, places, turns, deletes and comes back`, async ({ page }) => {
      await start(page);
      await setUp(page, s);
      await page.getByLabel('Search').fill(NAMES[s.part].replace(/\s+/g, ' ').toLowerCase());
      await page.locator(`.part-tile[data-part="${s.part}"]`).first().click();
      await waitPlacing(page, s.part);
      const point = await screen(page, s.at);
      await page.mouse.move(point.x + 3, point.y + 3, { steps: 2 });
      await page.mouse.move(point.x, point.y, { steps: 2 });
      await expect(page.locator('#ghost-status')).toHaveText(s.ghost ?? 'connects here');
      await expect.poll(async () => fitsOf(s, await ghostResult(page))).toBe(true);
      if (s.turn?.placing) {
        for (let i = 0; i < s.turn.presses; i += 1) await page.locator('#rotate-part').click();
        await page.mouse.move(point.x, point.y, { steps: 2 });
        await expect.poll(async () => shape(await ghostResult(page))).toEqual(shape(s.turn.placing));
      }
      const before = await size(page);
      await page.mouse.down();
      await page.mouse.up();
      await expect.poll(() => size(page)).toBe(before + 1);
      const placed = await last(page);
      if (s.turn?.placing) expect(shape(placed)).toEqual(shape(s.turn.placing));
      else expect(fitsOf(s, placed)).toBe(true);
      await page.keyboard.press('Escape');
      // Delete, then Undo brings it back where it was
      await run(page, (id) => window.studbench.editor.select(id), placed.id);
      await page.keyboard.press('Delete');
      await expect.poll(() => size(page)).toBe(before);
      await page.locator('#undo').click();
      await expect.poll(() => size(page)).toBe(before + 1);
      expect(shape(await run(page, (id) => window.studbench.editor.model.get(id), placed.id))).toEqual(shape(placed));
    });
  }
});

test.describe('every family by touch on a tablet', () => {
  test.use({ viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true });
  for (const s of SCENARIOS) {
    test(`${s.family}: a tap snaps it in place, Turn turns it, Delete and Undo`, async ({ page }) => {
      await start(page);
      await setUp(page, s);
      const cdp = await page.context().newCDPSession(page);
      const tap = async (x, y) => {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 0 }] });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await frames(page, 2);
      };
      const tapOn = async (locator) => {
        await locator.scrollIntoViewIfNeeded();
        const b = await locator.boundingBox();
        await tap(b.x + b.width / 2, b.y + b.height / 2);
      };
      await page.getByLabel('Search').fill(NAMES[s.part].replace(/\s+/g, ' ').toLowerCase());
      await tapOn(page.locator(`.part-tile[data-part="${s.part}"]`).first());
      await waitPlacing(page, s.part);
      await page.evaluate(() => document.getElementById('workspace').scrollIntoView({ block: 'center' }));
      const before = await size(page);
      const point = await screen(page, s.at);
      await expect(async () => {
        if ((await size(page)) === before) await tap(point.x, point.y);
        expect(await size(page)).toBe(before + 1);
      }).toPass({ timeout: 15000 });
      const placed = await last(page);
      expect(fitsOf(s, placed), JSON.stringify(shape(placed))).toBe(true);
      await tapOn(page.locator('#place-done'));
      await expect.poll(() => run(page, () => window.studbench.editor.state.mode)).toBe('idle');
      await run(page, (id) => window.studbench.editor.select(id), placed.id);
      // Turn on the placed part: the family's turn about its joint, where it has one
      if (s.turn?.selected) {
        for (let i = 0; i < s.turn.presses; i += 1) await tapOn(page.locator('#handles:not([hidden]) [data-handle="turn"], #touch-bar:not([hidden]) [data-action="rotate"]:not([hidden])')); // the handles' Turn (#212), or the context bar's without room for them (#215)
        await expect.poll(async () => shape(await run(page, (id) => window.studbench.editor.model.get(id), placed.id))).toEqual(shape(s.turn.selected));
      }
      const now = await run(page, (id) => window.studbench.editor.model.get(id), placed.id);
      await tapOn(page.locator('#touch-bar [data-action="remove"]'));
      await expect.poll(() => size(page)).toBe(before);
      await tapOn(page.locator('#undo'));
      await expect.poll(() => size(page)).toBe(before + 1);
      expect(shape(await run(page, (id) => window.studbench.editor.model.get(id), placed.id))).toEqual(shape(now));
    });
  }
});
