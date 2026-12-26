// The status on touch is one short line and never hides a place the user aims at (#238), by real touch on
// a phone (both ways round), a tablet and an open foldable, for grown-ups and in kids mode:
// - while placing, the status is one line (the ghost's words take it while it has something to say);
// - a finger pressed where the line is reaches the view: the ghost shows under the finger, the line fades
//   while the finger is under it, and lifting places the part;
// - the review's minifigure on a phone held upright (grown-up): with the neck right under the status line,
//   the head goes on with the first press.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, ready, LOAD, frames } from './fixtures.js';
import { statusLine } from './guard.js';
import { XRAY_MS } from '../../public/js/snap-feedback.js';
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
}

async function fingers(page) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  return { down: (p) => send('touchStart', [[p.x, p.y]]), up: () => send('touchEnd', []) };
}

const run = (page, fn, arg) => page.evaluate(fn, arg);
const size = (page) => run(page, () => window.studbench.editor.model.size);

/** Starts placing a part the way the palette does, and waits for its ghost. */
async function choose(page, part) {
  await run(page, (p) => window.studbench.palette.pick(p), part);
  await expect.poll(() => run(page, (p) => {
    const { state, sizes } = window.studbench.editor;
    return state.mode === 'placing' && !!state.ghost && state.spec.part === p && Array.isArray(sizes.get(p)?.studs);
  }, part), LOAD).toBe(true);
}

/** Moves the view (keeping its angle) so that the model point `p` shows at the screen point `to`. */
async function bring(page, p, to) {
  await run(page, ({ p: q, to: s }) => {
    const { editor, view } = window.studbench;
    view.pauseFollow();
    const { THREE, camera, controls } = view;
    for (let i = 0; i < 40; i += 1) {
      const now = editor.screenPoint(q);
      const h = view.renderer.domElement.clientHeight;
      const perPx = (2 * camera.position.distanceTo(controls.target) * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) / h;
      const up = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).setY(0).normalize(); /* forward on the ground: the view keeps its target on it */
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
      const shift = right.multiplyScalar((now.x - s.x) * perPx).sub(up.multiplyScalar((now.y - s.y) * perPx));
      camera.position.add(shift);
      controls.target.add(shift);
      controls.update();
      camera.updateMatrixWorld();
    }
  }, { p, to });
  await frames(page, 2);
}

/** The middle of the status line's first shown line (kids: where it would stand), in client px. */
const linePoint = (page) => run(page, () => {
  const p = document.querySelector('.edit-status');
  const span = [...p.querySelectorAll('span')].find((s) => s.getBoundingClientRect().width > 2);
  const r = (span ?? p).getBoundingClientRect();
  return span ? { x: r.left + Math.min(r.width / 2, 60), y: r.top + r.height / 2 } : { x: r.left + 40, y: r.top + 14 };
});

const SCREENS = [
  ['a phone', { width: 390, height: 844 }],
  ['a phone held sideways', { width: 844, height: 390 }],
  ['a tablet in landscape', { width: 1180, height: 820 }],
  ['an open foldable', { width: 889, height: 560 }],
];

for (const [where, viewport] of SCREENS) {
  for (const kids of [false, true]) {
    test.describe(`the status line on ${where}${kids ? ', kids mode' : ''}`, () => {
      test.use({ viewport, hasTouch: true, isMobile: Math.min(viewport.width, viewport.height) < 500 });

      test('one line while placing; a finger where it is reaches the view and places the part', async ({ page }) => {
        test.setTimeout(90000);
        await start(page, { kids });
        await choose(page, '3001.dat');
        await expect(page.locator('#edit-status')).toContainText(/./);
        await statusLine(page, `${where}, placing`);
        // the plate under the line: brought there, then pressed through the line
        const spot = await linePoint(page);
        await bring(page, { x: 0, y: 0, z: 0 }, spot);
        const touch = await fingers(page);
        const before = await size(page);
        await touch.down(spot);
        // the press itself aims (the ghost from before the press does not count), at a place it fits
        await expect.poll(() => run(page, () => {
          const { state } = window.studbench.editor;
          return state.press?.kind === 'aim' && !!state.press.target && !!state.ghost?.visible && state.result?.valid !== false;
        })).toBe(true);
        if (!kids) await expect(page.locator('.edit-status')).toHaveAttribute('data-under', 'true');
        await statusLine(page, `${where}, aiming`);
        await touch.up();
        await expect.poll(() => size(page)).toBe(before + 1);
        await expect(page.locator('.edit-status')).not.toHaveAttribute('data-under', 'true');
      });
    });
  }
}

test.describe('the minifigure on a phone held upright (grown-up)', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('with the neck under the status line, the head goes on with the first press', async ({ page }) => {
    test.setTimeout(90000);
    await start(page);
    await run(page, () => {
      const { model } = window.studbench.editor;
      model.add({ part: '73200b-f1.dat', colour: 1, position: { x: 0, y: -40, z: -10 } });
      model.add({ part: '76382p00.dat', colour: 4, position: { x: 0, y: -72, z: -10 } });
    });
    await choose(page, '3626c.dat');
    const neck = { x: 0, y: -76, z: -10 };
    await bring(page, neck, await linePoint(page));
    const point = await run(page, (q) => window.studbench.editor.screenPoint(q), neck);
    // the neck is right under the line
    const line = await page.locator('.edit-status').boundingBox();
    expect(point.y >= line.y && point.y <= line.y + line.height, 'the neck is under the status line').toBe(true);
    // press, look, lift: the lift comes as soon as the aim connects, well before a finger held still
    // XRAY_MS (#214) would see through the figure and aim at the plate behind it
    const touch = await fingers(page);
    // (the clock starts once the browser has handled the press: a busy runner may take seconds to hand it over)
    await touch.down(point);
    const pressed = Date.now();
    await page.waitForFunction(() => { const { state } = window.studbench.editor; return state.press?.kind === 'aim' && !!state.result?.connected; }, null, { polling: 'raf', timeout: XRAY_MS / 2 });
    await touch.up();
    expect(Date.now() - pressed, 'a short press, no hold').toBeLessThan(XRAY_MS);
    await expect.poll(() => run(page, () => window.studbench.editor.model.parts.at(-1).part)).toBe('3626c.dat');
    await expect.poll(() => run(page, () => window.studbench.editor.model.parts.at(-1).position.y)).toBe(-96);
  });
});
