// Kids' signs and the buttons around placing (#151), with real touch on tablets, a foldable and a phone.
// The ✓/✗ is ONE small sign at the ghost (no disc in the corner that looks like a button), a tap on a
// sign or beyond the plate places nothing, the ghost never hangs off the plate, icons are centred, the
// palette's highlight means "being placed now", and Turn, Delete, Undo, Redo, Paint and + look the way
// they work in every mode.
import { test, expect, frames, LOAD, SIZE_TOLERANCE } from './fixtures.js';
import { start } from './guard.js';
import { LONG_PRESS_MS } from '../../public/js/touch.js';
import { XRAY_MS } from '../../public/js/snap-feedback.js';

const SIZES = { 'tablet portrait': [820, 1180], 'tablet landscape': [1180, 820], foldable: [884, 904], phone: [390, 844] };

const editor = (page, fn, arg) => page.evaluate(fn, arg);
const size = (page) => editor(page, () => window.studbench.editor.model.size);
const mode = (page) => editor(page, () => window.studbench.editor.state.mode);
const at = (page, x, y, z) => editor(page, (p) => window.studbench.editor.screenPoint(p), { x, y, z });
const result = (page) => editor(page, () => window.studbench.editor.state.result?.position ?? null);

// real touch events through the browser
async function finger(page) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  return {
    async tap(x, y) { await send('touchStart', [[x, y]]); await send('touchEnd', []); await frames(page, 2); },
    async hold(x, y, wait) { await send('touchStart', [[x, y]]); await wait(); await send('touchEnd', []); await frames(page, 2); },
    async drag(from, to, steps = 8) {
      await send('touchStart', [from]);
      for (let i = 1; i <= steps; i += 1) await send('touchMove', [[from[0] + ((to[0] - from[0]) * i) / steps, from[1] + ((to[1] - from[1]) * i) / steps]]);
      await send('touchEnd', []);
      await frames(page, 2);
    },
  };
}
const centre = (box) => [box.x + box.width / 2, box.y + box.height / 2];
const tapOn = async (page, touch, locator) => touch.tap(...centre(await locator.boundingBox()));

/** Picks a part in the kids' palette (through its group) and waits until its ghost is there. */
async function place(page, part = '3001.dat') {
  // the group first, unless its parts are shown already
  if (!(await page.locator(`.part-tile[data-part="${part}"]`).count())) await page.locator('.group-tile[data-group="bricks"]').evaluate((tile) => tile.click());
  await page.locator(`.part-tile[data-part="${part}"]`).evaluate((tile) => tile.click());
  await expect.poll(() => editor(page, () => {
    const { state } = window.studbench.editor;
    return state.mode === 'placing' && state.ghost?.visible ? state.spec.part : '';
  }), LOAD).toBe(part);
}

/** Moves the camera away, so the plate is small in the middle and the view's corners are beyond it. */
async function zoomOut(page, factor = 2.6) {
  await editor(page, (k) => {
    const v = window.studbench.view;
    v.camera.position.sub(v.controls.target).multiplyScalar(k).add(v.controls.target);
    v.controls.update();
  }, factor);
  await frames(page, 2);
}

/** The signs a child sees over the view: the badge and any status line shown bigger than words for screen readers. */
const signs = (page) => page.evaluate(() => [...document.querySelectorAll('#workspace .ghost-badge, #workspace .edit-status span')]
  .filter((e) => e.checkVisibility() && e.getBoundingClientRect().width > 2)
  .map((e) => { const r = e.getBoundingClientRect(); return { name: e.id || e.className, state: e.dataset.state, x: r.x + r.width / 2, y: r.y + r.height / 2 }; }));

/** The ghost's box on the screen. */
const ghostRect = (page) => editor(page, () => {
  const { view, editor: ed } = window.studbench;
  const box = new view.THREE.Box3().setFromObject(ed.state.ghost);
  const rect = view.renderer.domElement.getBoundingClientRect();
  const r = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
    const v = new view.THREE.Vector3(x, y, z).project(view.camera);
    const sx = rect.left + ((v.x + 1) / 2) * rect.width;
    const sy = rect.top + ((1 - v.y) / 2) * rect.height;
    r.left = Math.min(r.left, sx); r.right = Math.max(r.right, sx); r.top = Math.min(r.top, sy); r.bottom = Math.max(r.bottom, sy);
  }
  return r;
});
const away = (p, r) => Math.hypot(Math.max(r.left - p.x, 0, p.x - r.right), Math.max(r.top - p.y, 0, p.y - r.bottom));

/** At most one sign, and it is at the ghost. */
async function oneSignAtTheGhost(page, state) {
  const shown = await signs(page);
  expect(shown, 'one sign at a time').toHaveLength(1);
  expect(shown[0].name).toContain('ghost-badge');
  if (state) expect(shown[0].state).toBe(state);
  expect(away(shown[0], await ghostRect(page)), 'the sign is at the ghost').toBeLessThanOrEqual(40);
  return shown[0];
}

/**
 * The middle of the bounding box of the coloured pixels in a screenshot of `box`, relative to the
 * box's middle. The picture is read on a blank page (the app's Content-Security-Policy refuses data: URLs).
 */
async function inkCentre(page, box) {
  const png = await page.screenshot({ clip: box });
  const blank = await page.context().newPage();
  const ink = await blank.evaluate(async ({ data, w, h }) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const g = canvas.getContext('2d');
    g.drawImage(bitmap, 0, 0);
    const { data: px } = g.getImageData(0, 0, bitmap.width, bitmap.height);
    const ink = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
    let n = 0;
    for (let y = 0; y < bitmap.height; y += 1) for (let x = 0; x < bitmap.width; x += 1) {
      const i = (y * bitmap.width + x) * 4;
      const [r, gr, b] = [px[i], px[i + 1], px[i + 2]];
      if (Math.max(r, gr, b) - Math.min(r, gr, b) <= 50) continue; // not red or green ink (the green #2E7D32 spans 79)
      n += 1;
      ink.left = Math.min(ink.left, x); ink.right = Math.max(ink.right, x + 1);
      ink.top = Math.min(ink.top, y); ink.bottom = Math.max(ink.bottom, y + 1);
    }
    const k = bitmap.width / w;
    return { dx: (ink.left + ink.right) / 2 / k - w / 2, dy: (ink.top + ink.bottom) / 2 / k - h / 2, n };
  }, { data: png.toString('base64'), w: box.width, h: box.height });
  await blank.close();
  return ink;
}

/** No element that is not a button looks like one: a 56 px circle with a shadow (#151). */
async function noFakeButtons(page, screen) {
  const fakes = await page.evaluate((least) => [...document.querySelectorAll('body *')].filter((e) => {
    if (!e.checkVisibility()) return false;
    const r = e.getBoundingClientRect();
    const s = getComputedStyle(e);
    const round = parseFloat(s.borderTopLeftRadius) >= Math.min(r.width, r.height) / 2 - 1 || s.borderTopLeftRadius.endsWith('%');
    // the size tolerance: a 56 px box can measure 55.99997 (#176)
    return r.width >= least && r.height >= least && round && s.boxShadow !== 'none' && !e.closest('button, [role="button"], a[href], summary, label');
  }).map((e) => e.id || e.className), 56 - SIZE_TOLERANCE);
  expect(fakes, `${screen}: round, shadowed things are buttons`).toEqual([]);
}

for (const [name, [width, height]] of Object.entries(SIZES)) {
  test.describe(name, () => {
    test.use({ viewport: { width, height }, hasTouch: true, isMobile: true });

    test(`one sign at the ghost, and a tap on a sign or beyond the plate places nothing (#151, ${name})`, async ({ page }) => {
      await start(page, { kids: true });
      await place(page);
      await zoomOut(page);
      const touch = await finger(page);
      const n = await size(page);
      // a part down on free plate, then the same spot again: kids mode puts the next one beside it
      const free = await at(page, -200, 0, 200);
      await touch.tap(free.x, free.y);
      await expect.poll(() => size(page)).toBe(n + 1);
      // no ghost and no sign is left inside the new part (#211): they come back with the next finger
      await expect.poll(() => signs(page)).toEqual([]);
      expect(await editor(page, () => window.studbench.editor.state.ghost.visible)).toBe(false);
      // the old corner discs are gone: the status lines are for screen readers only
      for (const id of ['#edit-status', '#ghost-status']) expect((await page.locator(id).boundingBox())?.width ?? 0, id).toBeLessThanOrEqual(1);
      await noFakeButtons(page, 'placing');
      // a tap where the corner sign used to be, beyond the plate: nothing goes down, the ghost waits red at the plate's edge
      const view = await page.locator('#scene').boundingBox();
      await touch.tap(view.x + 40, view.y + (width <= 700 ? 104 : 88));
      await frames(page, 4);
      expect(await size(page)).toBe(n + 1);
      const ghostBefore = await result(page);
      expect(Math.max(Math.abs(ghostBefore.x), Math.abs(ghostBefore.z))).toBeLessThanOrEqual(330);
      await expect(page.locator('#edit-status')).toHaveAttribute('data-state', 'error');
      await oneSignAtTheGhost(page, 'error'); // one ✗, not two
      await expect(page.locator('.ghost-badge')).toHaveClass(/shake/);
      // a tap on the sign: nothing goes down
      const sign = await oneSignAtTheGhost(page, 'error');
      await touch.tap(sign.x, sign.y);
      await frames(page, 4);
      expect(await size(page)).toBe(n + 1);
      // a ghost dragged beyond the plate's edge waits at the edge, red, and is not put down there
      const g = await at(page, ghostBefore.x, ghostBefore.y, ghostBefore.z);
      await touch.drag([g.x, g.y], [view.x + 30, view.y + 30], 10);
      await expect.poll(() => size(page)).toBe(n + 1);
      const edge = await result(page);
      expect(Math.max(Math.abs(edge.x), Math.abs(edge.z))).toBeLessThanOrEqual(330);
    });
  });
}

test.describe('tablet', () => {
  test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: true });

  test('every sign is centred in its box; no round, shadowed thing that is not a button (#151)', async ({ page }) => {
    await start(page, { kids: true });
    await place(page);
    const fits = await at(page, -200, 0, 200);
    await page.mouse.move(fits.x, fits.y);
    const badge = page.locator('.ghost-badge');
    await expect(badge).toHaveAttribute('data-state', 'ok');
    for (const state of ['ok', 'error']) {
      if (state === 'error') {
        const view = await page.locator('#scene').boundingBox();
        await page.mouse.move(view.x + 20, view.y + 20); // beyond the plate
        await expect(badge).toHaveAttribute('data-state', 'error');
      }
      await editor(page, () => document.querySelector('.ghost-badge').classList.remove('shake')); // the shake moves it sideways
      await frames(page, 2);
      const ink = await inkCentre(page, await badge.boundingBox());
      expect(ink.n, `${state}: the icon is drawn`).toBeGreaterThan(20);
      expect(Math.abs(ink.dx), `${state}: centred across`).toBeLessThanOrEqual(2);
      expect(Math.abs(ink.dy), `${state}: centred up and down`).toBeLessThanOrEqual(2);
    }
    await noFakeButtons(page, 'placing beyond the plate');
    // a panel's ✗: a plain sign in the panel, centred too
    await page.keyboard.press('Escape');
    await page.locator('#gallery-open').evaluate((b) => b.click());
    await expect(page.locator('#gallery-panel')).toBeVisible();
    await editor(page, () => { const s = document.getElementById('gallery-status'); s.dataset.state = 'error'; s.textContent = 'That did not work.'; });
    const status = page.locator('#gallery-status');
    await expect(status).toHaveClass(/shake/);
    await editor(page, () => document.getElementById('gallery-status').classList.remove('shake'));
    const box = await status.boundingBox();
    expect(box.width).toBeCloseTo(40, 0);
    const ink = await inkCentre(page, box);
    expect(Math.abs(ink.dx)).toBeLessThanOrEqual(2);
    expect(Math.abs(ink.dy)).toBeLessThanOrEqual(2);
    await noFakeButtons(page, 'a panel with a ✗');
  });

  test('without a ghost a ✗ shows for a moment at the selected part, then goes (#151)', async ({ page }) => {
    await start(page, { kids: true });
    await editor(page, () => window.studbench.editor.select(1));
    const part = await editor(page, () => window.studbench.editor.screenPoint(window.studbench.editor.model.get(1).position));
    await editor(page, () => { const s = document.getElementById('edit-status'); s.dataset.state = 'error'; s.textContent = 'Cannot turn it: it overlaps another part.'; });
    const badge = page.locator('.ghost-badge');
    await expect(badge).toBeVisible();
    await expect(badge).toHaveAttribute('data-state', 'error');
    const b = await badge.boundingBox();
    expect(Math.hypot(b.x + b.width / 2 - part.x, b.y + b.height - part.y)).toBeLessThanOrEqual(40);
    await expect(badge).toBeHidden(LOAD);
    // nothing selected: in the middle of the view
    await editor(page, () => { window.studbench.editor.select(null); const s = document.getElementById('edit-status'); s.textContent = ''; s.dataset.state = 'error'; s.textContent = 'Something went wrong.'; });
    await expect(badge).toBeVisible();
    await editor(page, () => document.querySelector('.ghost-badge').classList.remove('shake')); // the shake moves it sideways
    const view = await page.locator('#workspace').boundingBox();
    const c = await badge.boundingBox();
    expect(Math.abs(c.x + c.width / 2 - (view.x + view.width / 2))).toBeLessThanOrEqual(2);
    await expect(badge).toBeHidden(LOAD);
  });

  test('the palette tile is highlighted exactly while its part is being placed, for every way in and out (#151)', async ({ page }) => {
    await start(page, { kids: true });
    const touch = await finger(page);
    const highlight = async () => {
      const [pressed, edit, part] = await page.evaluate(() => [
        [...document.querySelectorAll('.part-tile[aria-pressed="true"]')].map((t) => t.dataset.part),
        document.getElementById('workspace').dataset.editMode,
        window.studbench.editor.state.spec?.part,
      ]);
      expect(pressed).toEqual(edit === 'placing' ? [part] : []);
      return edit;
    };
    const tile = page.locator('.part-tile[data-part="3001.dat"]');
    // in: a tile; out: the same tile again
    await place(page);
    expect(await highlight()).toBe('placing');
    await tile.evaluate((t) => t.click());
    await expect.poll(() => mode(page)).toBe('idle');
    expect(await highlight()).toBe('idle');
    // in: Add part (+) with the part chosen before, no highlight while not placing; out: Done
    await tapOn(page, touch, page.locator('#add-part'));
    await expect.poll(() => mode(page)).toBe('placing');
    expect(await highlight()).toBe('placing');
    await tapOn(page, touch, page.locator('#place-done'));
    await expect.poll(() => mode(page)).toBe('idle');
    expect(await highlight()).toBe('idle');
    // another tile while placing moves the highlight; Escape ends it
    await place(page);
    await place(page, '3003.dat');
    expect(await highlight()).toBe('placing');
    await page.keyboard.press('Escape');
    await expect.poll(() => mode(page)).toBe('idle');
    expect(await highlight()).toBe('idle');
  });

  test('a finger held on a part while placing only aims: placing goes on, the part under it turns see-through (#211, #214); a tap stacks (#136)', async ({ page }) => {
    await start(page, { kids: true });
    await place(page);
    const touch = await finger(page);
    const n = await size(page);
    const top = await at(page, -60, -24, 0); // the free top of the first brick of the model (the 2 x 2 on it starts at x -40)
    await touch.tap(top.x, top.y);
    await expect.poll(() => size(page)).toBe(n + 1); // a tap on the top stacks (#136)
    const other = await at(page, 100, -8, 60);
    await touch.hold(other.x, other.y, async () => {
      await expect.poll(() => editor(page, () => !!window.studbench.editor.state.ghost?.visible)).toBe(true);
      await oneSignAtTheGhost(page, 'ok'); // the ✓ while the finger is down
      // held well past a long press (in page time): still placing, nothing selected, nothing down yet
      await page.evaluate((ms) => new Promise((done) => { setTimeout(done, ms); }), LONG_PRESS_MS + 300);
      expect(await mode(page)).toBe('placing');
      expect(await size(page)).toBe(n + 1);
      // held still, the finger sees through the part under it (#214); a green aim is only given up for a place
      // that fits right behind that part, else it stays where it was shown (#241)
      const shown = await editor(page, () => ({ ...window.studbench.editor.state.result.position, valid: window.studbench.editor.state.result.valid }));
      await page.evaluate((ms) => new Promise((done) => { setTimeout(done, ms); }), XRAY_MS + 400);
      if (shown.valid) {
        const now = await editor(page, () => window.studbench.editor.state.result);
        expect(now.valid, 'still green').toBe(true);
      } else {
        await expect.poll(() => editor(page, () => window.studbench.editor.state.seeThrough.size), { timeout: 10000 }).toBeGreaterThan(0);
      }
    });
    await expect.poll(() => editor(page, () => window.studbench.editor.state.press)).toBe(null); // lifted: it goes where the ghost was, behind that part, if it fits there
    expect(await mode(page)).toBe('placing');
    expect(await editor(page, () => [...window.studbench.editor.state.selection])).toEqual([]);
  });
});

test.describe('buttons by mode', () => {
  test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: true });

  /** Every bottom-bar and context-bar button is enabled as expected, and disabled ones look it. */
  async function looks(page, screen, wanted) {
    const shown = await page.evaluate((ids) => Object.fromEntries(ids.map((sel) => {
      const b = document.querySelector(sel);
      if (!b || !b.checkVisibility()) return [sel, 'hidden'];
      const s = getComputedStyle(b);
      const faded = parseFloat(s.opacity) <= 0.5 && s.filter.includes('grayscale');
      return [sel, b.disabled ? (faded ? 'off' : 'off but looks on') : (faded ? 'on but looks off' : 'on')];
    })), Object.keys(wanted));
    // 'any': on or off as the history has it, as long as it looks the way it is
    for (const [sel, want] of Object.entries(wanted)) if (want === 'any' && ['on', 'off'].includes(shown[sel])) shown[sel] = 'any';
    expect(shown, screen).toEqual(wanted);
  }
  const bar = (action) => `#touch-bar [data-action="${action}"]`;
  // on touch the build bar keeps Undo, Redo, + and, while placing, Turn for the ghost; the rest is in the context bar (#215)
  const BOTTOM = ['#undo', '#redo', '#rotate-part', '#delete-part', '#add-part'];
  // Turn and Tip are on the handles next to the selection (#212), the rest in the context bar (#215)
  const CONTEXT = ['#handles [data-handle="turn"]', '#handles [data-handle="tip"]', ...['remove', 'paint', 'undo', 'done'].map(bar)];

  test('Turn, Tip, Delete, Undo, Redo, Paint and + do what they look like in every mode (#151, #215)', async ({ page }) => {
    await start(page, { kids: true });
    const touch = await finger(page);
    const all = (bottom, context) => Object.fromEntries([...BOTTOM.map((s, i) => [s, bottom[i]]), ...CONTEXT.map((s, i) => [s, context[i]])]);
    const hidden = CONTEXT.map(() => 'hidden');

    // idle, nothing selected: Turn and Delete have nothing to act on
    await looks(page, 'idle', all(['any', 'off', 'hidden', 'hidden', 'on'], hidden));

    // placing, nothing put down yet: Turn turns the ghost, Delete has nothing to take back
    await place(page);
    await looks(page, 'placing', all(['any', 'off', 'on', 'hidden', 'on'], hidden));
    await tapOn(page, touch, page.locator('#rotate-part'));
    await expect.poll(() => editor(page, () => window.studbench.editor.state.rotation)).toBe(1);
    expect(await mode(page)).toBe('placing');

    // placing, one part put down: Undo takes it back and Redo brings it again, still placing
    const n = await size(page);
    const free = await at(page, -200, 0, 200);
    await touch.tap(free.x, free.y);
    await expect.poll(() => size(page)).toBe(n + 1);
    await looks(page, 'placing after a part', all(['on', 'off', 'on', 'hidden', 'on'], hidden));
    await tapOn(page, touch, page.locator('#undo'));
    await expect.poll(() => size(page)).toBe(n);
    expect(await mode(page)).toBe('placing');
    await looks(page, 'placing after Undo', all(['any', 'on', 'on', 'hidden', 'on'], hidden));
    await tapOn(page, touch, page.locator('#redo'));
    await expect.poll(() => size(page)).toBe(n + 1);
    // + keeps placing
    await touch.tap(free.x, free.y);
    await expect.poll(() => size(page)).toBe(n + 2);
    await tapOn(page, touch, page.locator('#add-part'));
    await expect.poll(() => mode(page)).toBe('placing');
    await looks(page, 'placing, + again', all(['on', 'off', 'on', 'hidden', 'on'], hidden));

    // Done: the part placed last is selected, with its context bar
    const last = await editor(page, () => window.studbench.editor.state.last);
    await tapOn(page, touch, page.locator('#place-done'));
    await expect.poll(() => mode(page)).toBe('idle');
    expect(await editor(page, () => [...window.studbench.editor.state.selection])).toEqual([last]);
    await expect(page.locator('#touch-bar')).toBeVisible();
    await looks(page, 'selected', all(['on', 'off', 'hidden', 'hidden', 'on'], ['on', 'on', 'on', 'on', 'on', 'on']));
    // the handles' Turn turns it, Paint paints it in the colour picked at the bar, its Delete deletes it
    await tapOn(page, touch, page.locator('#handles [data-handle="turn"]'));
    await expect.poll(() => editor(page, (id) => window.studbench.editor.model.get(id).rotation, last)).toBe(1);
    await tapOn(page, touch, page.locator(bar('paint'))); // the colour picker at the bar (#152)
    await tapOn(page, touch, page.locator('#paint-picker [data-colour="1"]'));
    await expect.poll(() => editor(page, (id) => window.studbench.editor.model.get(id).colour, last)).toBe(1);
    await tapOn(page, touch, page.locator(bar('remove')));
    await expect.poll(() => editor(page, (id) => window.studbench.editor.model.get(id) ?? null, last)).toBeNull();
    await looks(page, 'after deleting', { '#rotate-part': 'hidden', '#delete-part': 'hidden', '#undo': 'on', '#redo': 'off', [bar('undo')]: 'on' });
    // Undo and Redo
    await tapOn(page, touch, page.locator('#undo'));
    await expect.poll(() => editor(page, (id) => !!window.studbench.editor.model.get(id), last)).toBe(true);
    await looks(page, 'after Undo', { '#redo': 'on' });
    await tapOn(page, touch, page.locator('#redo'));
    await expect.poll(() => editor(page, (id) => !!window.studbench.editor.model.get(id), last)).toBe(false);
  });
});
