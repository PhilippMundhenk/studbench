// The view follows the build (#219), by real touch on a phone, a tablet and an open foldable, for grown-ups
// and in kids mode, and with a mouse: parts put down towards the edge of the view stay in view (the camera
// glides after the finger lifted, never while it is down), the angle stays, a stud stays 32 px or more on a
// touch screen; a pan pauses following (Reset view shows it) and Reset view starts it again.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, ready, LOAD } from './fixtures.js';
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
  await page.evaluate(() => document.getElementById('workspace').scrollIntoView({ block: 'center' }));
}

async function fingers(page) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p, id) => ({ x: p.x, y: p.y, id })) });
  return { down: (...p) => send('touchStart', p), move: (...p) => send('touchMove', p), up: () => send('touchEnd', []) };
}

const editor = (page, fn, arg) => page.evaluate(fn, arg);
const size = (page) => editor(page, () => window.studbench.editor.model.size);
const camera = (page) => editor(page, () => {
  const v = window.studbench.view;
  const r = (n) => Math.round(n * 100) / 100;
  return { position: v.camera.position.toArray().map(r), target: v.controls.target.toArray().map(r), az: r(v.controls.getAzimuthalAngle()), polar: r(v.controls.getPolarAngle()) };
});
const settled = (page) => expect.poll(() => editor(page, () => window.studbench.view.gliding), LOAD).toBe(false);

/**
 * A spot on the plate near an edge of the view: from the point the view looks at, whole studs along LDraw
 * (dx, dz), the furthest one still on the plate and on the view itself (not under a button), within the
 * outer tenth of the view. Screen px, or null.
 */
async function nearEdge(page, dx, dz) {
  return page.evaluate(([dx, dz]) => {
    const { view, editor: ed } = window.studbench;
    const rect = view.renderer.domElement.getBoundingClientRect();
    const t = view.controls.target;
    let best = null;
    for (let s = 1; s <= 15; s += 1) {
      const q = { x: Math.round(t.x / 20) * 20 + dx * s * 20, y: 0, z: Math.round(-t.z / 20) * 20 + dz * s * 20 };
      if (Math.max(Math.abs(q.x), Math.abs(q.z)) > 280) break; // the 32 x 32 plate ends at 320
      const p = ed.screenPoint(q);
      const ndc = { x: ((p.x - rect.left) / rect.width) * 2 - 1, y: ((p.y - rect.top) / rect.height) * 2 - 1 };
      if (Math.max(Math.abs(ndc.x), Math.abs(ndc.y)) > 0.97 || p.y > innerHeight - 4) break;
      if (document.elementFromPoint(p.x, p.y)?.id === 'scene' && Math.max(Math.abs(ndc.x), Math.abs(ndc.y)) >= 0.8) best = p;
    }
    return best;
  }, [dx, dz]);
}

/** True when every corner of part `id` is inside the view (in -1..1, with a little margin). */
const inView = (page, id) => editor(page, (i) => {
  const { view, editor: ed } = window.studbench;
  const box = new view.THREE.Box3().setFromObject(ed.objects.get(i));
  for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
    const v = new view.THREE.Vector3(x, y, z).project(view.camera);
    if (v.z > 1 || Math.abs(v.x) > 0.97 || Math.abs(v.y) > 0.97) return false;
  }
  return true;
}, id);

/** How big a 1 × 1 plate standing at the point the view looks at is on the screen: the larger side of its box, in px (as touch-editing.spec.js measures it). */
const studPx = (page) => editor(page, () => {
  const { view, editor: ed } = window.studbench;
  const t = view.controls.target;
  const corners = [];
  for (const dx of [-10, 10]) for (const y of [-8, 0]) for (const dz of [-10, 10]) corners.push(ed.screenPoint({ x: t.x + dx, y, z: -t.z + dz }));
  const xs = corners.map((c) => c.x);
  const ys = corners.map((c) => c.y);
  return Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
});

const SCREENS = [
  ['a phone', { width: 390, height: 844 }],
  ['a tablet', { width: 1180, height: 820 }],
  ['an open foldable', { width: 889, height: 560 }],
];

for (const [where, viewport] of SCREENS) {
  for (const kids of [false, true]) {
    test.describe(`by touch on ${where}${kids ? ', kids mode' : ''}`, () => {
      test.use({ viewport, hasTouch: true, isMobile: true });

      test('parts put down near the edge stay in view; nothing moves while a finger is down; a pan pauses following, Reset view starts it again (#219)', async ({ page }) => {
        test.setTimeout(120000);
        await start(page, { kids });
        const touch = await fingers(page);
        await editor(page, () => window.studbench.palette.pick('3003.dat'));
        await expect.poll(() => editor(page, () => window.studbench.editor.state.mode === 'placing' && !!window.studbench.editor.state.ghost), LOAD).toBe(true);
        await expect(page.locator('#reset-view')).not.toHaveAttribute('data-follow', 'off');

        let followed = 0;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1]]) {
          const edge = await nearEdge(page, dx, dy);
          if (!edge) continue; // that side of the view is all buttons
          const n = await size(page);
          const before = await camera(page);
          await touch.down(edge);
          await touch.move({ x: edge.x + 3, y: edge.y + 2 }); // a wobble: still where it came down
          expect(await camera(page), 'no camera motion while the finger is down').toEqual(before);
          await touch.up();
          await expect.poll(() => size(page)).toBe(n + 1);
          await settled(page);
          const id = await editor(page, () => window.studbench.editor.model.parts.at(-1).id);
          await expect.poll(() => editor(page, (i) => !!window.studbench.editor.objects.get(i), id), LOAD).toBe(true);
          expect(await inView(page, id), `the part put down at the ${dx || dy} edge is in view`).toBe(true);
          const after = await camera(page);
          if (JSON.stringify(after.target) !== JSON.stringify(before.target) || JSON.stringify(after.position) !== JSON.stringify(before.position)) followed += 1;
          expect([after.az, after.polar], 'the angle stays').toEqual([before.az, before.polar]);
          expect(await studPx(page), 'a stud stays big enough for a finger').toBeGreaterThanOrEqual(31.5);
        }

        expect(followed, 'the view followed at least once').toBeGreaterThan(0);

        // a two-finger pan pauses following: Reset view shows it, and a part at the edge does not move the view
        const view = await page.locator('#scene').boundingBox();
        const y = view.y + Math.min(view.height, page.viewportSize().height - view.y) / 2;
        const a = { x: view.x + view.width / 2 - 50, y };
        const b = { x: view.x + view.width / 2 + 50, y };
        await touch.down(a, b);
        for (let i = 1; i <= 5; i += 1) await touch.move({ x: a.x + i * 6, y: a.y + i * 4 }, { x: b.x + i * 6, y: b.y + i * 4 });
        await touch.up();
        await expect(page.locator('#reset-view')).toHaveAttribute('data-follow', 'off');
        expect(await editor(page, () => window.studbench.view.following)).toBe(false);
        const edge = await nearEdge(page, 1, 0);
        if (edge) {
          const n = await size(page);
          const before = await camera(page);
          await touch.down(edge);
          await touch.up();
          await expect.poll(() => size(page)).toBe(n + 1);
          await page.evaluate(() => new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(done)); }));
          expect(await camera(page), 'paused: the view stays').toEqual(before);
        }
        // Reset view starts it again
        await page.locator('#reset-view').tap();
        await expect(page.locator('#reset-view')).toHaveAttribute('data-follow', 'on');
        expect(await editor(page, () => window.studbench.view.following)).toBe(true);
      });
    });
  }
}

test.describe('with a mouse', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('a part put down near the edge stays in view; the wheel pauses following (#219)', async ({ page }) => {
    await start(page);
    await editor(page, () => window.studbench.palette.pick('3003.dat'));
    await expect.poll(() => editor(page, () => window.studbench.editor.state.mode === 'placing' && !!window.studbench.editor.state.ghost), LOAD).toBe(true);
    // a set-up shortcut: closer in, so the plate reaches beyond the view (the desktop's start view shows it all)
    await editor(page, () => {
      const v = window.studbench.view;
      v.camera.position.sub(v.controls.target).multiplyScalar(0.35).add(v.controls.target);
      v.controls.update();
    });
    const edge = await nearEdge(page, 1, 0);
    expect(edge, 'a spot near the right edge').not.toBe(null);
    await page.mouse.move(edge.x, edge.y);
    await page.mouse.down();
    await page.mouse.up();
    await expect.poll(() => size(page)).toBe(1);
    await settled(page);
    await expect.poll(() => editor(page, () => !!window.studbench.editor.objects.get(1)), LOAD).toBe(true);
    expect(await inView(page, 1)).toBe(true);
    const view = await page.locator('#scene').boundingBox();
    await page.mouse.move(view.x + view.width / 2, view.y + view.height / 2);
    await page.mouse.wheel(0, 200);
    await expect(page.locator('#reset-view')).toHaveAttribute('data-follow', 'off');
    await page.locator('#reset-view').click();
    await expect(page.locator('#reset-view')).toHaveAttribute('data-follow', 'on');
  });
});
