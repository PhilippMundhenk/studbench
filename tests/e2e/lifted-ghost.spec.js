// A lifted ghost with a stem and a shadow (#213), by real touch on a phone, a tablet and an open foldable, for
// grown-ups and in kids mode, and with a mouse: while a part is dragged (placed by a moving finger, or a
// selected part moved) it floats 1.5 studs above where it lands, a shadow covers that footprint and a stem joins
// them; the landing stays at the finger (not studs behind it); the empty outline at the old place goes; dragged
// back to where it started, the move is off.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, ready, LOAD, drawn } from './fixtures.js';
import { FIXTURE_LIBRARY } from '../helpers/zip.js';
import { LIFT_LDU, SWIPE_REST_MS } from '../../public/js/touch.js';
const rest = (page) => page.evaluate((ms) => new Promise((done) => { setTimeout(done, ms); }), SWIPE_REST_MS + 50); // a finger that aims rests before it lifts; a swipe does not (#240)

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
  const send = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  return { down: (p) => send('touchStart', [[p.x, p.y]]), move: (p) => send('touchMove', [[p.x, p.y]]), up: () => send('touchEnd', []) };
}

const editor = (page, fn, arg) => page.evaluate(fn, arg);
const at = (page, x, y, z) => editor(page, (p) => window.studbench.editor.screenPoint(p), { x, y, z });
const size = (page) => editor(page, () => window.studbench.editor.model.size);
const onView = (page, p) => page.evaluate((q) => document.elementFromPoint(q.x, q.y)?.id === 'scene', p);

/** What the view shows of a dragged part: the ghost's height over its landing, the shadow and stem, the outline, its screen box. */
const lifted = (page) => editor(page, () => {
  const { view, editor: ed } = window.studbench;
  const { state } = ed;
  const landing = view.scene.getObjectByName('landing');
  const outline = view.scene.children.find((o) => o.type === 'Box3Helper');
  if (!state.ghost?.visible || !state.result) return { ghost: false, landing: landing.visible, outline: outline.visible };
  const box = new view.THREE.Box3().setFromObject(state.ghost);
  const rect = view.renderer.domElement.getBoundingClientRect();
  let bottom = -Infinity;
  for (const x of [box.min.x, box.max.x]) for (const z of [box.min.z, box.max.z]) {
    const v = new view.THREE.Vector3(x, box.min.y, z).project(view.camera);
    bottom = Math.max(bottom, rect.top + ((1 - v.y) / 2) * rect.height);
  }
  const shadow = landing.children[0].getWorldPosition(new view.THREE.Vector3());
  return {
    ghost: true,
    above: Math.round(state.result.position.y - state.ghost.position.y), // LDraw: -y is up
    landing: landing.visible,
    shadow: { x: Math.round(shadow.x), z: Math.round(-shadow.z) }, // three to LDraw
    at: { x: state.result.position.x, z: state.result.position.z },
    outline: outline.visible,
    bottom,
  };
});

/**
 * A point on part `id` where a finger really takes it: on the view itself (on a phone the context bar may
 * sit over the selection, #137) and where the app picks that part; the middle of its top first. Null when
 * none is free.
 */
const grabPoint = (page, id) => editor(page, (i) => {
  const { editor: ed } = window.studbench;
  const p = ed.model.get(i).position;
  const tries = [];
  for (const [dx, dy, dz] of [[0, 0, 0], [0, 12, -20], [-20, 0, 0], [20, 0, 0], [0, 12, 20], [-20, 12, -20], [20, 12, -20]]) tries.push(ed.screenPoint({ x: p.x + dx, y: p.y + dy, z: p.z + dz }));
  return tries.find((q) => document.elementFromPoint(q.x, q.y)?.id === 'scene' && ed.pickPart(q.x, q.y) === i) ?? null;
}, id);

const SCREENS = [
  ['a phone', { width: 390, height: 844 }],
  ['a tablet', { width: 1180, height: 820 }],
  ['an open foldable', { width: 889, height: 560 }],
];

for (const [where, viewport] of SCREENS) {
  for (const kids of [false, true]) {
    test.describe(`by touch on ${where}${kids ? ', kids mode' : ''}`, () => {
      test.use({ viewport, hasTouch: true, isMobile: true });

      test('a dragged part floats over its landing with a stem and a shadow, the landing stays at the finger; dragged back, a move is off (#213)', async ({ page }) => {
        test.setTimeout(90000);
        await start(page, { kids });
        const touch = await fingers(page);

        // placing: a press shows the part where it goes; once the finger moves, it floats over that spot
        await editor(page, () => window.studbench.palette.pick('3003.dat'));
        await expect.poll(() => editor(page, () => window.studbench.editor.state.mode === 'placing' && !!window.studbench.editor.state.ghost), LOAD).toBe(true);
        const a = await at(page, -40, 0, 0);
        const b = await at(page, 60, 0, 40);
        expect(await onView(page, a) && await onView(page, b)).toBe(true);
        await touch.down(a);
        await expect.poll(async () => (await lifted(page)).above).toBe(0); // a press: not lifted yet
        expect((await lifted(page)).landing).toBe(false);
        for (let i = 1; i <= 8; i += 1) await touch.move({ x: a.x + ((b.x - a.x) * i) / 8, y: a.y + ((b.y - a.y) * i) / 8 });
        await expect.poll(async () => (await lifted(page)).at).toEqual({ x: 60, z: 40 }); // right at the finger, not studs behind it
        const shown = await lifted(page);
        expect(shown).toMatchObject({ ghost: true, above: LIFT_LDU, landing: true, shadow: { x: 60, z: 40 } });
        expect(shown.bottom, 'the floating part is above the finger').toBeLessThan(b.y);
        await rest(page);
        await touch.up();
        await expect.poll(() => size(page)).toBe(1);
        expect(await editor(page, () => window.studbench.editor.model.get(1).position)).toEqual({ x: 60, y: -24, z: 40 });
        expect(await lifted(page)).toMatchObject({ ghost: false, landing: false });
        await editor(page, () => window.studbench.editor.donePlacing());
        await expect.poll(() => editor(page, () => window.studbench.editor.state.mode)).toBe('idle');

        // moving the selected part: the same lift, the shadow, no outline left at the old place; the finger
        // takes it where the app picks it and nothing covers it
        await expect.poll(() => editor(page, () => [...window.studbench.editor.state.selection])).toEqual([1]);
        // the part is drawn (only a drawn part is picked) and the bar has found its place: wait for both
        await expect(page.locator('#touch-bar')).toBeVisible();
        await expect.poll(() => grabPoint(page, 1), LOAD).not.toBeNull();
        const top = await grabPoint(page, 1);
        const steps = await editor(page, () => window.studbench.history.size);
        // a spot 70 px away on the view itself (the selection's handles, #212, sit on one side of it)
        let c = null;
        for (const [dx, dy] of [[-70, 10], [70, 10], [0, 70], [-70, -50], [70, -50]]) {
          if (await onView(page, { x: top.x + dx, y: top.y + dy })) { c = { x: top.x + dx, y: top.y + dy }; break; }
        }
        expect(c, 'a free spot next to the part').not.toBeNull();
        // down and the moves go out together: a slow runner must not turn the pause into a long press
        const sent = [touch.down(top)];
        for (let i = 1; i <= 8; i += 1) sent.push(touch.move({ x: top.x + ((c.x - top.x) * i) / 8, y: top.y + ((c.y - top.y) * i) / 8 }));
        await Promise.all(sent);
        await expect.poll(async () => (await lifted(page)).landing).toBe(true);
        const moving = await lifted(page);
        expect(moving).toMatchObject({ ghost: true, above: LIFT_LDU, outline: false });
        expect(moving.shadow).toEqual(moving.at);
        // back to where it started: the ghost and the shadow go, the part shows where it is; lifting changes nothing
        for (let i = 7; i >= 0; i -= 1) await touch.move({ x: top.x + ((c.x - top.x) * i) / 8, y: top.y + ((c.y - top.y) * i) / 8 });
        await expect.poll(async () => (await lifted(page)).ghost).toBe(false);
        expect(await lifted(page)).toMatchObject({ landing: false, outline: true });
        expect(await editor(page, () => window.studbench.editor.objects.get(1).visible)).toBe(true);
        await touch.up();
        await expect.poll(() => editor(page, () => window.studbench.editor.state.mode)).toBe('idle');
        expect(await editor(page, () => window.studbench.editor.model.get(1).position)).toEqual({ x: 60, y: -24, z: 40 });
        expect(await editor(page, () => window.studbench.history.size)).toBe(steps);
      });
    });
  }
}

test.describe('with a mouse', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('a part dragged with the mouse floats over its landing too; let go, it lands there (#213)', async ({ page }) => {
    await start(page);
    await editor(page, () => window.studbench.editor.model.add({ part: '3003.dat', colour: 4, position: { x: 0, y: -24, z: 0 } }));
    await expect.poll(() => drawn(page), LOAD).toBe(1);
    const from = await at(page, 0, -12, -20); // its front face
    const to = await at(page, 80, 0, -20);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 8 });
    await expect.poll(async () => (await lifted(page)).landing).toBe(true);
    const shown = await lifted(page);
    expect(shown).toMatchObject({ ghost: true, above: LIFT_LDU, outline: false });
    expect(shown.shadow).toEqual(shown.at);
    await page.mouse.up();
    await expect.poll(() => editor(page, () => window.studbench.editor.model.get(1).position.x)).not.toBe(0);
    expect(await lifted(page)).toMatchObject({ ghost: false, landing: false });
  });
});
