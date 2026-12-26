// Snap and target feedback (#214), by real touch on a phone, a tablet and an open foldable, for grown-ups and
// in kids mode: the studs a part will cover glow; a finger feels a tick for each new place and a buzz on red;
// a stud hidden inside a wall is not reported as "fits here": a finger held still sees through the wall, the
// wall turns see-through and the part goes inside; a tap in the middle of a doorway hangs the door in its
// frame, with a ring at the hinge; Turn on the door shows its angle (kids: the arc only).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, ready, LOAD, drawn } from './fixtures.js';
import { FIXTURE_LIBRARY } from '../helpers/zip.js';
import { TICK } from '../../public/js/snap-feedback.js';
import { SWIPE_REST_MS } from '../../public/js/touch.js';
const rest = (page) => page.evaluate((ms) => new Promise((done) => { setTimeout(done, ms); }), SWIPE_REST_MS + 50); // a finger that aims rests before it lifts; a swipe does not (#240)

const KIDS = JSON.stringify({ active: 'p1', list: [{ id: 'main', name: 'Family', kids: false }, { id: 'p1', name: 'Mia', kids: true }] });

async function start(page, { kids = false } = {}) {
  await page.addInitScript(() => {
    window.vibes = [];
    Object.defineProperty(Navigator.prototype, 'vibrate', { configurable: true, value: (p) => { window.vibes.push(p); return true; } });
  });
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
const aimed = (page) => editor(page, () => {
  const { state } = window.studbench.editor;
  return state.ghost?.visible && state.result ? { ...state.result.position, valid: state.result.valid, connected: !!state.result.connected } : null;
});
const glowing = (page) => editor(page, () => {
  const g = window.studbench.view.model.getObjectByName('glowing studs');
  return g.visible ? g.count : 0;
});
const ringShown = (page) => editor(page, () => window.studbench.view.model.getObjectByName('connection ring').visible);
const ghostWords = (page) => page.locator('#ghost-status').textContent();
/** A set-up shortcut: the view looks at an LDraw point (on a phone the build buttons float over the bottom of the view). */
const lookAt = (page, p) => editor(page, (q) => {
  const v = window.studbench.view;
  v.pauseFollow(); // the view stays where the test looks (following the build: follow.spec.js, #219)
  const shift = new v.THREE.Vector3(q.x, -q.y, -q.z).sub(v.controls.target);
  v.controls.target.add(shift);
  v.camera.position.add(shift);
  v.controls.update();
}, p);

async function add(page, parts) {
  const n = await size(page);
  await editor(page, (list) => list.forEach((p) => window.studbench.editor.model.add(p)), parts);
  await expect.poll(() => drawn(page), LOAD).toBe(n + parts.length);
}

async function choose(page, part) {
  await editor(page, (p) => window.studbench.palette.pick(p), part);
  await expect.poll(() => editor(page, (p) => {
    const { state, sizes, connectors } = window.studbench.editor;
    return state.mode === 'placing' && !!state.ghost && state.spec.part === p && sizes.has(p) && connectors.has(p);
  }, part), LOAD).toBe(true);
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

      test('glowing studs and ticks; a hidden stud is not "fits here": held still, the wall turns see-through and the part goes inside (#214)', async ({ page }) => {
        test.setTimeout(120000);
        await start(page, { kids });
        const touch = await fingers(page);
        // two walls two bricks high, front and back, with room for a 2 x 2 brick between them that the
        // front wall hides
        await add(page, [
          { part: '3001.dat', colour: 4, position: { x: 0, y: -24, z: -40 } },
          { part: '3001.dat', colour: 4, position: { x: 0, y: -48, z: -40 } },
          { part: '3001.dat', colour: 4, position: { x: 0, y: -24, z: 40 } },
          { part: '3001.dat', colour: 4, position: { x: 0, y: -48, z: 40 } },
        ]);
        await choose(page, '3003.dat');
        await lookAt(page, { x: 40, y: -24, z: 0 });

        // on the plate beside the walls, on the side the camera looks from: all four studs under the 2 x 2 glow; sliding along, a tick per place
        const a = await at(page, 140, 0, 0);
        const b = await at(page, 60, 0, 0);
        expect(await onView(page, a) && await onView(page, b)).toBe(true);
        await editor(page, () => { window.vibes.length = 0; });
        await touch.down(a);
        await expect.poll(() => glowing(page)).toBe(4);
        for (let i = 1; i <= 8; i += 1) await touch.move({ x: a.x + ((b.x - a.x) * i) / 8, y: a.y + ((b.y - a.y) * i) / 8 });
        await expect.poll(() => aimed(page)).toMatchObject({ x: 60, z: 0, valid: true });
        expect(await glowing(page)).toBe(4);
        expect((await editor(page, () => window.vibes)).filter((v) => v === TICK).length, 'a tick for each new place').toBeGreaterThanOrEqual(3);
        await rest(page);
        await touch.up();
        await expect.poll(() => size(page)).toBe(5);
        expect(await glowing(page)).toBe(0); // placed: nothing glows until the next finger

        // on the top of the wall: it stacks there, visible, "fits here"; a 2 x 2 on a 2 x 4 covers 4 studs
        const top = await at(page, 0, -48, -40);
        await touch.down(top);
        await expect.poll(() => aimed(page)).toMatchObject({ x: 0, y: -72, z: -40, valid: true });
        expect(await glowing(page)).toBe(4);
        expect(await ghostWords(page)).toBe('fits here');
        // slid to where the hidden spot between the walls is and held still, the finger sees through the
        // wall in front, brick by brick: the part goes between the walls
        const gap = await at(page, 0, 0, 0);
        for (let i = 1; i <= 6; i += 1) await touch.move({ x: top.x + ((gap.x - top.x) * i) / 6, y: top.y + ((gap.y - top.y) * i) / 6 });
        await expect.poll(() => aimed(page), { timeout: 15000 }).toMatchObject({ x: 0, y: -24, z: 0, valid: true });
        const behind = await aimed(page);
        const seeThrough = await editor(page, () => [...window.studbench.editor.state.seeThrough].sort());
        expect(seeThrough.length, 'the wall in front is see-through').toBeGreaterThan(0);
        expect(await ghostWords(page), 'a hidden place is never just "fits here"').not.toBe('fits here');
        await rest(page);
        await touch.up();
        await expect.poll(() => size(page)).toBe(6);
        expect(await editor(page, () => window.studbench.editor.model.parts.at(-1).position)).toEqual({ x: behind.x, y: -24, z: behind.z });
        // placed: nothing is see-through any more, nothing glows
        expect(await editor(page, () => window.studbench.editor.state.seeThrough.size)).toBe(0);
        expect(await glowing(page)).toBe(0);
        // the wall itself is drawn again
        expect(await editor(page, () => [1, 2, 3, 4].every((id) => !window.studbench.editor.objects.get(id).userData.seeThrough))).toBe(true);
      });

      test('the whole doorway is a target: the door hangs in its frame with a ring at the hinge; Turn shows its angle (#214)', async ({ page }) => {
        test.setTimeout(90000);
        await start(page, { kids });
        const touch = await fingers(page);
        await add(page, [{ part: '60596.dat', colour: 15, position: { x: 0, y: -144, z: 10 } }]);
        await expect.poll(() => editor(page, () => window.studbench.editor.connectors.get('60596.dat')?.length ?? 0), LOAD).toBeGreaterThan(0);
        await choose(page, '60623.dat');
        await lookAt(page, { x: 0, y: -72, z: 10 });
        // the middle of the opening, a little to the left: no part is there, the floor behind it is far away
        const middle = await at(page, -10, -70, 10);
        expect(await onView(page, middle)).toBe(true);
        await touch.down(middle);
        await expect.poll(() => aimed(page)).toMatchObject({ x: -32, y: -144, z: 15, valid: true, connected: true });
        expect(await ringShown(page)).toBe(true);
        expect(await ghostWords(page)).toBe('connects here');
        await touch.up();
        await expect.poll(() => size(page)).toBe(2);
        expect(await ringShown(page)).toBe(false);
        await editor(page, () => window.studbench.editor.donePlacing());
        await expect.poll(() => editor(page, () => window.studbench.editor.state.mode)).toBe('idle');

        // Turn swings it open: the angle shows at the door, as an arc (and in degrees for grown-ups)
        await editor(page, () => window.studbench.editor.select(2));
        // on touch Turn is on the handles beside the door (#212); in the context bar only when they have no room (#215)
        const turn = page.locator('#handles:not([hidden]) [data-handle="turn"], #touch-bar:not([hidden]) [data-action="rotate"]:not([hidden])');
        await expect(turn).toBeVisible();
        const sign = page.locator('.angle-sign');
        await expect(async () => {
          if ((await sign.getAttribute('data-angle')) !== '45') await turn.tap();
          await expect(sign).toHaveAttribute('data-angle', '45', { timeout: 1000 });
        }).toPass({ timeout: 15000 });
        await expect(sign).toBeVisible();
        await expect(sign).toHaveAttribute('aria-label', /45°/);
        if (kids) await expect(sign.locator('.angle-text')).toBeHidden();
        else await expect(sign.locator('.angle-text')).toHaveText('45°');
        await turn.tap();
        await expect(sign).toHaveAttribute('data-angle', '90');
      });
    });
  }
}
