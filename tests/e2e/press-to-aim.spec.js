// Press to aim, lift to place (#211), the review's tasks (#202) by real touch on a phone, a tablet and an
// open foldable, for grown-ups and in kids mode, and with a mouse:
// - a 3-high wall of bricks in a running bond: while the finger is down the ghost shows exactly where the
//   brick goes, and every brick lands there (no misplacement, nothing one level up);
// - the car's base: two wheel holders tapped on the plate land on whole studs right under the finger
//   (their pins make the box a stud wider; before #211 they landed half a stud off), and a turned 2 × 4
//   plate tapped over the middle bridges both;
// - a part tile dragged into the view with the mouse is placed where the button is let go.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, ready, LOAD, frames } from './fixtures.js';
import { FIXTURE_LIBRARY } from '../helpers/zip.js';

const KIDS = JSON.stringify({ active: 'p1', list: [{ id: 'main', name: 'Family', kids: false }, { id: 'p1', name: 'Mia', kids: true }] });

async function start(page, { kids = false } = {}) {
  if (kids) await page.addInitScript((k) => { if (!localStorage.getItem('studbench.profiles')) localStorage.setItem('studbench.profiles', k); }, KIDS);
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
  await expect(page.locator('html')).toHaveAttribute('data-kids', String(kids));
  await page.evaluate(() => document.getElementById('workspace').scrollIntoView({ block: 'center' }));
}

async function fingers(page) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  return { down: (p) => send('touchStart', [[p.x, p.y]]), move: (p) => send('touchMove', [[p.x, p.y]]), up: () => send('touchEnd', []) };
}

const editor = (page, fn, arg) => page.evaluate(fn, arg);
const at = (page, x, y, z) => editor(page, (p) => window.studbench.editor.screenPoint(p), { x, y, z });
const size = (page) => editor(page, () => window.studbench.editor.model.size);
const aimed = (page) => editor(page, () => {
  const { state } = window.studbench.editor;
  return state.ghost?.visible && state.result ? { ...state.result.position, valid: state.result.valid } : null;
});
const last = (page) => editor(page, () => {
  const p = window.studbench.editor.model.parts.at(-1);
  return { part: p.part, ...p.position, rotation: p.rotation };
});
const onView = (page, p) => page.evaluate((q) => document.elementFromPoint(q.x, q.y)?.id === 'scene', p);

/** Starts placing a part the way the palette does, and waits for its ghost and its studs. */
async function choose(page, part) {
  await editor(page, (p) => window.studbench.palette.pick(p), part);
  await expect.poll(() => editor(page, (p) => {
    const { state, sizes } = window.studbench.editor;
    return state.mode === 'placing' && state.ghost && state.spec.part === p && Array.isArray(sizes.get(p)?.studs);
  }, part), LOAD).toBe(true);
}

/**
 * Presses a finger on the view at an LDraw point, checks that the ghost shows `want` while the finger is
 * still down (the aim before the part is down), then lifts it and checks the part landed there.
 */
async function pressAndLift(page, touch, point, want) {
  await expect.poll(() => editor(page, () => !!window.studbench.view.gliding)).toBe(false); // the view followed the last part (#219)
  const p = await at(page, point.x, point.y, point.z);
  expect(await onView(page, p), `nothing covers the view at ${Math.round(p.x)}, ${Math.round(p.y)}`).toBe(true);
  const n = await size(page);
  await touch.down(p);
  // read at once and lift: a finger held still for long sees through the part under it (#214)
  const shown = await aimed(page);
  const down = await size(page);
  await touch.up();
  expect(shown, 'the ghost showed where it goes before the finger lifted').toEqual({ x: want.x, y: want.y, z: want.z, valid: true });
  expect(down, 'nothing was down while the finger was').toBe(n);
  await expect.poll(() => size(page)).toBe(n + 1);
  expect(await last(page)).toMatchObject(want);
  await expect.poll(() => aimed(page), 'no ghost left inside the new part').toBe(null);
}

const SCREENS = [
  ['a phone', { width: 390, height: 844 }],
  ['a tablet', { width: 1180, height: 820 }],
  ['an open foldable', { width: 889, height: 560 }],
];

for (const [where, viewport] of SCREENS) {
  for (const kids of [false, true]) {
    test.describe(`by touch on ${where}${kids ? ', kids mode' : ''}`, () => {
      test.use({ viewport, hasTouch: true, isMobile: true });

      test('a 3-high wall lands brick by brick where the ghost showed it; holders land on whole studs and a plate bridges them (#211)', async ({ page }) => {
        test.setTimeout(120000);
        await start(page, { kids });
        const touch = await fingers(page);
        // the tasks of #211 with a view that stays put (following the build is tested in follow.spec.js, #219)
        await editor(page, () => window.studbench.view.pauseFollow());

        // the wall: 2 × 4 bricks in a running bond, three rows; each press aims at the top it goes on
        await choose(page, '3001.dat');
        const wall = [
          [{ x: -40, y: 0, z: 20 }, { x: -40, y: -24, z: 20 }],
          [{ x: 40, y: 0, z: 20 }, { x: 40, y: -24, z: 20 }],
          [{ x: -5, y: -24, z: 20 }, { x: 0, y: -48, z: 20 }], // a little to the left of the joint: on the left brick
          [{ x: 75, y: -24, z: 20 }, { x: 80, y: -48, z: 20 }],
          [{ x: -35, y: -48, z: 20 }, { x: -40, y: -72, z: 20 }],
          [{ x: 35, y: -48, z: 20 }, { x: 40, y: -72, z: 20 }],
        ];
        for (const [point, want] of wall) await pressAndLift(page, touch, point, { part: '3001.dat', ...want, rotation: 0 });
        expect(await size(page)).toBe(6);
        await editor(page, () => window.studbench.editor.donePlacing());

        // the car's base, in front of the wall: two wheel holders (pins along x) right under the finger, on
        // whole studs (the one further away first, so nothing hides its spot)
        // the view looks at where the car goes (a set-up shortcut: on a phone the build buttons float over the
        // bottom of the view, where the front of the plate is)
        await editor(page, () => {
          const v = window.studbench.view;
          const shift = new v.THREE.Vector3(0, 0, 60).sub(v.controls.target); // three.js z 60 = LDraw z -60
          v.controls.target.add(shift);
          v.camera.position.add(shift);
          v.controls.update();
        });
        await choose(page, '4600.dat');
        const h = await editor(page, () => window.studbench.editor.sizes.get('4600.dat').h); // the pins reach a little below the plate
        await pressAndLift(page, touch, { x: 0, y: 0, z: -40 }, { part: '4600.dat', x: 0, y: -h, z: -40 });
        await pressAndLift(page, touch, { x: 0, y: 0, z: -80 }, { part: '4600.dat', x: 0, y: -h, z: -80 });
        // the 2 × 4 plate, turned to run along the car, over the middle: it sits on both holders
        await choose(page, '3020.dat');
        await editor(page, () => document.getElementById('rotate-part').click());
        await expect.poll(() => editor(page, () => window.studbench.editor.state.rotation)).toBe(1);
        await pressAndLift(page, touch, { x: 0, y: -h, z: -60 }, { part: '3020.dat', x: 0, y: -h - 8, z: -60, rotation: 1 });
      });
    });
  }
}

test.describe('with a mouse', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('a tile dragged into the view is placed where the button is let go; let go over the palette, nothing goes down (#211)', async ({ page }) => {
    await start(page);
    expect(await page.locator('#turn-view').isVisible(), 'no turn knob for a mouse').toBe(false);
    const tile = page.locator('.part-tile[data-part="3003.dat"]').first();
    await tile.scrollIntoViewIfNeeded();
    // a long press on a tile is no context menu, and its picture is not dragged away by the browser
    expect(await tile.evaluate((el) => ['contextmenu', 'dragstart'].map((type) => {
      const e = new Event(type, { bubbles: true, cancelable: true });
      el.querySelector('img, span').dispatchEvent(e);
      return e.defaultPrevented;
    }))).toEqual([true, true]);
    const t = await tile.boundingBox();
    const to = await at(page, 60, 0, 20);
    expect(await onView(page, to)).toBe(true);
    await page.mouse.move(t.x + t.width / 2, t.y + t.height / 2);
    await page.mouse.down();
    await page.mouse.move(t.x + t.width / 2 + 30, t.y + t.height / 2, { steps: 3 });
    await expect.poll(() => editor(page, () => window.studbench.editor.state.mode), LOAD).toBe('placing');
    await page.mouse.move(to.x, to.y, { steps: 8 });
    await expect.poll(() => aimed(page)).toEqual({ x: 60, y: -24, z: 20, valid: true });
    await page.mouse.up();
    await expect.poll(() => size(page)).toBe(1);
    expect(await last(page)).toMatchObject({ part: '3003.dat', x: 60, y: -24, z: 20 });
    // the drag's end is no click on the tile: placing goes on with the same part
    await frames(page, 2);
    expect(await editor(page, () => window.studbench.editor.state.mode)).toBe('placing');
    // dragged and let go over the palette: nothing more
    await page.mouse.move(t.x + t.width / 2, t.y + t.height / 2);
    await page.mouse.down();
    await page.mouse.move(t.x + t.width / 2 + 30, t.y + t.height / 2 + 10, { steps: 3 });
    await page.mouse.up();
    await frames(page, 2);
    expect(await size(page)).toBe(1);
  });
});
