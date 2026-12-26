// The per-screen layout guard (#101), shared by screens.spec.js and insecure.spec.js; the touch bars'
// free view and overlap rule (#215).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, ready, LOAD, drawn, frames } from './fixtures.js';

// the demo library of the screenshots (hand-made parts with the palette's list of parts)
const LIBRARY = resolve(import.meta.dirname, '../../tools/demo-library');
const KIDS = JSON.stringify({ active: 'p1', list: [{ id: 'main', name: 'Family', kids: false }, { id: 'p1', name: 'Mia', kids: true }] });
const MODEL = [['3001.dat', 4, -40, -24, 0], ['3001.dat', 4, 40, -24, 0], ['3003.dat', 14, -20, -48, 0], ['3020.dat', 15, 0, -56, 0], ['3022.dat', 14, 100, -8, 60]]
  .map(([part, colour, x, y, z]) => ({ part, colour, position: { x, y, z } }));

export async function start(page, { library = true, kids = false } = {}) {
  await page.route('**/ldraw/**', (route) => {
    if (!library) return route.fulfill({ status: 404, body: 'Not found' });
    const path = decodeURIComponent(new URL(route.request().url()).pathname.replace(/^\/ldraw\//, ''));
    try {
      return route.fulfill({ status: 200, contentType: 'text/plain', body: readFileSync(resolve(LIBRARY, path)) });
    } catch {
      return route.fulfill({ status: 404, body: 'Not found' });
    }
  });
  if (kids) await page.addInitScript((k) => { if (!localStorage.getItem('studbench.profiles')) localStorage.setItem('studbench.profiles', k); }, KIDS);
  await ready(page);
  await expect(page.locator('html')).toHaveAttribute('data-library', library ? 'server' : 'none', LOAD);
  if (!library) return;
  await page.evaluate((parts) => parts.forEach((p) => window.studbench.editor.model.add(p)), MODEL);
  await expect.poll(() => drawn(page), LOAD).toBe(MODEL.length);
  await page.waitForFunction(() => !document.querySelector('.part-tile[data-preview="drawing"]'));
}

/** Every visible control is the topmost thing at its centre and inside the screen; the page fits the width. */
export async function guard(page, screen) {
  const problems = await page.evaluate(() => {
    const out = [];
    const vw = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth > vw + 1) out.push(`the page is ${document.documentElement.scrollWidth} px wide on a ${vw} px screen`);
    // an open panel, dialog or menu covers what is behind it on purpose
    const overlays = '.panel-card:not([hidden]), dialog[open], .menu[open] .menu-panel, .tool-menu[data-open="true"] .tool-menu-list';
    const name = (el) => (el.id ? `#${el.id}` : `${el.tagName.toLowerCase()} "${(el.getAttribute('aria-label') || el.textContent).trim().slice(0, 40)}"`);
    const controls = [...document.querySelectorAll('button, a[href], input:not([type="hidden"]), select, summary')]
      .filter((el) => !el.closest('.skip-link') && el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }))
      .filter((el) => { const r = el.getBoundingClientRect(); return r.width > 2 && r.height > 2; }); // not the words for screen readers
    for (const el of controls) {
      el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      const box = el.getBoundingClientRect();
      if (box.left < -1 || box.right > vw + 1) { out.push(`${name(el)} is cut off at the side (${Math.round(box.left)}..${Math.round(box.right)} of ${vw})`); continue; }
      const r = el.getClientRects()[0] ?? box; // a link that wraps: its first line
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (!top || top === el || el.contains(top)) continue;
      if (top.closest(overlays) && !el.closest(overlays)) continue; // behind the open panel, on purpose
      out.push(`${name(el)} is covered by ${name(top)}`);
    }
    window.scrollTo(0, 0);
    // no internal keys, placeholders or broken numbers as words on the screen
    const text = document.body.innerText;
    for (const m of text.matchAll(/\b[a-z]+(?:_[a-z]+)*\.[a-z0-9]+(?:_[a-z0-9]+)+\b|\{[a-z_]+\}|\bundefined\b|\bNaN\b|\[object Object\]/g)) out.push(`"${m[0]}" shows as text`);
    return out;
  });
  expect(problems, `${screen}: controls free and inside the screen`).toEqual([]);
}

/**
 * Touch bars without overlap (#215): the bars over the 3D view (the build bar where it floats, the
 * context bar, the view's buttons, the parts list, the status line, Done, the paint picker and the
 * selection's handles, #212) never overlap each other, and at least 55 % of the 3D view stays free of
 * them: a tap there reaches the view. The share is sampled every 10 px over the part of the view on
 * the screen; what lets taps through (the status line, the signs on the ghost) does not count as a bar.
 */
export const FREE_VIEW = 0.55;
export async function freeView(page, screen) {
  const { free, overlaps } = await page.evaluate(() => {
    const view = document.getElementById('scene');
    const c = view.getBoundingClientRect();
    const [x0, x1, y0, y1] = [Math.max(0, c.left), Math.min(innerWidth, c.right), Math.max(0, c.top), Math.min(innerHeight, c.bottom)];
    let all = 0;
    let open = 0;
    for (let x = x0 + 5; x < x1; x += 10) {
      for (let y = y0 + 5; y < y1; y += 10) {
        all += 1;
        if (document.elementFromPoint(x, y) === view) open += 1;
      }
    }
    const shown = (el) => el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && el.getBoundingClientRect().width > 2 && el.getBoundingClientRect().height > 2;
    const bars = [...document.querySelectorAll('#build-bar, #touch-bar, .view-tools, #parts-list, .edit-status > span, #place-done, #paint-picker, .touch-handles')]
      .filter(shown).map((el) => ({ name: el.id ? `#${el.id}` : `.${el.className.split(' ')[0]}`, r: el.getBoundingClientRect() }));
    const out = [];
    for (const [i, a] of bars.entries()) {
      for (const b of bars.slice(i + 1)) {
        if (a.r.left < b.r.right - 1 && a.r.right > b.r.left + 1 && a.r.top < b.r.bottom - 1 && a.r.bottom > b.r.top + 1) out.push(`${a.name} overlaps ${b.name}`);
      }
    }
    return { free: all ? open / all : 0, overlaps: out };
  });
  expect(overlaps, `${screen}: the bars do not overlap`).toEqual([]);
  expect(free, `${screen}: at least 55 % of the 3D view is free of bars`).toBeGreaterThanOrEqual(FREE_VIEW);
}

/**
 * The status on touch (#238): at most one line shows (one span, at most 40 px high) and a finger reaches
 * the view through it (it lets the pointer through), so it never hides a place the user aims at.
 */
export async function statusLine(page, screen) {
  const lines = await page.evaluate(() => [...document.querySelectorAll('.edit-status > span')]
    .filter((s) => s.checkVisibility() && s.getBoundingClientRect().width > 2 && s.getBoundingClientRect().height > 2)
    .map((s) => ({ id: s.id, height: s.getBoundingClientRect().height, through: getComputedStyle(s).pointerEvents === 'none' })));
  expect(lines.length, `${screen}: one status line at most`).toBeLessThanOrEqual(1);
  for (const line of lines) {
    expect(line.height, `${screen}: #${line.id} is one line`).toBeLessThanOrEqual(40);
    expect(line.through, `${screen}: a finger reaches the view through #${line.id}`).toBe(true);
  }
}

/**
 * The parts a finger can tap (#237): those with a point of their top, middle, sides or the quarters of
 * their outline where the view itself is the topmost thing (no bar, handle or button over it) and a tap
 * picks that part, as ids; the selected parts left out.
 */
export async function tappableParts(page) {
  const points = await tapPoints(page);
  return Object.entries(points).filter(([, p]) => p).map(([id]) => Number(id));
}

/**
 * For each part not selected, a point where a finger takes it (#237): the first of its top, middle,
 * sides and the quarters of its outline where the view itself is on top and a tap picks that part, or
 * null when there is none; { id: point }.
 */
export function tapPoints(page) {
  return page.evaluate(() => {
    const { editor } = window.studbench;
    const out = {};
    for (const p of editor.model.parts) {
      if (editor.state.selection.has(p.id)) continue;
      const h = editor.sizes.get(p.part)?.h ?? 0;
      const c = p.position;
      const points = [c, { ...c, y: c.y + h / 2 }, ...[[10, 0], [-10, 0], [0, 10], [0, -10]].map(([dx, dz]) => ({ x: c.x + dx, y: c.y + h / 2, z: c.z + dz }))]
        .map((q) => editor.screenPoint(q));
      // and the middles of the quarters of its outline on the screen (a part seen big is tapped anywhere it shows)
      const { THREE, camera } = window.studbench.view;
      const view = document.getElementById('scene').getBoundingClientRect();
      const box = new THREE.Box3().setFromObject(editor.objects.get(p.id));
      const r = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
      for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
        const v = new THREE.Vector3(x, y, z).project(camera);
        const sx = view.left + ((v.x + 1) / 2) * view.width;
        const sy = view.top + ((1 - v.y) / 2) * view.height;
        Object.assign(r, { left: Math.min(r.left, sx), right: Math.max(r.right, sx), top: Math.min(r.top, sy), bottom: Math.max(r.bottom, sy) });
      }
      for (const [fx, fy] of [[0.5, 0.5], [0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) points.push({ x: r.left + (r.right - r.left) * fx, y: r.top + (r.bottom - r.top) * fy });
      out[p.id] = points.find((s) => document.elementFromPoint(s.x, s.y)?.id === 'scene' && editor.pickPart(s.x, s.y) === p.id) ?? null;
    }
    return out;
  });
}

/**
 * The move controls are in reach (#237): with a part selected by touch, the four arrows and ↑ / ↓ show
 * (on the handles, or in the context bar when the handles have no room), each inside the 3D view, the
 * topmost thing at its middle and at least 48 px (kids 56 px); and the context bar is not over the
 * selection's middle.
 */
export async function movesReachable(page, screen) {
  const problems = await page.evaluate(() => {
    const out = [];
    const min = document.documentElement.dataset.kids === 'true' ? 56 : 48;
    const view = document.getElementById('scene').getBoundingClientRect();
    for (const id of ['left', 'right', 'away', 'toward', 'up', 'down']) {
      const b = [...document.querySelectorAll(`#handles [data-handle="${id}"], #touch-bar [data-action="${id}"]`)].find((el) => el.checkVisibility());
      if (!b) { out.push(`${id} is missing`); continue; }
      const r = b.getBoundingClientRect();
      if (r.left < Math.max(0, view.left) - 1 || r.top < Math.max(0, view.top) - 1 || r.right > Math.min(innerWidth, view.right) + 1 || r.bottom > Math.min(innerHeight, view.bottom) + 1) out.push(`${id} is outside the view`);
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (!top || !b.contains(top)) out.push(`${id} is covered by ${top?.id || top?.className || top?.tagName}`);
      if (Math.min(r.width, r.height) < min - 0.5) out.push(`${id} is ${Math.round(Math.min(r.width, r.height))} px`);
    }
    // the context bar is never over the selection's middle
    const { editor, view: scene } = window.studbench;
    const bar = document.getElementById('touch-bar');
    if (!bar.hidden && editor.state.selection.size) {
      const b = bar.getBoundingClientRect();
      const box = new scene.THREE.Box3();
      for (const id of editor.state.selection) box.union(new scene.THREE.Box3().setFromObject(editor.objects.get(id)));
      // the middle of its outline on the screen, as the app measures it
      const r = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
      for (const px of [box.min.x, box.max.x]) for (const py of [box.min.y, box.max.y]) for (const pz of [box.min.z, box.max.z]) {
        const v = new scene.THREE.Vector3(px, py, pz).project(scene.camera);
        const sx = view.left + ((v.x + 1) / 2) * view.width;
        const sy = view.top + ((1 - v.y) / 2) * view.height;
        Object.assign(r, { left: Math.min(r.left, sx), right: Math.max(r.right, sx), top: Math.min(r.top, sy), bottom: Math.max(r.bottom, sy) });
      }
      const x = (r.left + r.right) / 2;
      const y = (r.top + r.bottom) / 2;
      if (x > b.left && x < b.right && y > b.top && y < b.bottom) out.push('the context bar covers the selection\'s middle');
    }
    return out;
  });
  expect(problems, `${screen}: the move controls are in reach`).toEqual([]);
}

/**
 * The touch bars in their three states (#215): nothing selected, a part selected by a real tap (the
 * context bar) and placing (Done); in each the bars do not overlap and the view stays free enough.
 * With the part selected every other part stays tappable and the moves are in reach (#237).
 * It ends as it started: placing stopped, nothing selected.
 */
export async function touchBars(page, screen) {
  await freeView(page, `${screen}, nothing selected`);
  const tappable = await tappableParts(page);
  const point = await page.evaluate(() => {
    const { editor } = window.studbench;
    for (const part of editor.model.parts) {
      const at = editor.screenPoint(part.position);
      if (document.elementFromPoint(at.x, at.y)?.id === 'scene') return at;
    }
    return null;
  });
  expect(point, `${screen}: a part of the model is in sight`).not.toBeNull();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: point.x, y: point.y, id: 0 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(page.locator('#touch-bar')).toBeVisible();
  await expect(page.locator('#edit-status')).not.toBeEmpty(); // what is selected: the bar has made room for it
  await frames(page, 2);
  await freeView(page, `${screen}, a part selected by touch`);
  const now = await tappableParts(page);
  const selected = await page.evaluate(() => [...window.studbench.editor.state.selection]);
  expect(tappable.filter((id) => !selected.includes(id) && !now.includes(id)), `${screen}: every other part stays tappable`).toEqual([]);
  await movesReachable(page, screen);
  // Done: in the row, or behind "…" on the smallest screens
  if (!(await page.locator('#touch-bar [data-action="done"]').isVisible())) await page.locator('#touch-bar [data-action="extra"]').tap();
  await page.locator('#touch-bar [data-action="done"]').tap();
  await expect(page.locator('#touch-bar')).toBeHidden();
  await page.locator('#add-part').tap();
  await expect(page.locator('#workspace')).toHaveAttribute('data-edit-mode', 'placing');
  await expect(page.locator('#place-done')).toBeVisible();
  await frames(page, 2);
  await freeView(page, `${screen}, placing`);
  await statusLine(page, `${screen}, placing`);
  await page.locator('#place-done').tap();
  await expect(page.locator('#workspace')).toHaveAttribute('data-edit-mode', 'idle');
}

/** Opens the ☰ drawer unless it is open. */
export async function openMenu(page) {
  if (!(await page.locator('.menu-panel').isVisible())) await page.locator('.menu summary').click();
  await expect(page.locator('.menu-panel')).toBeVisible();
}
export const closeMenu = async (page) => { if (await page.locator('.menu-panel').isVisible()) await page.locator('.menu summary').click(); };

/**
 * Kids mode without words (#138): no visible text longer than 3 characters (a number, a ✓) on the
 * screen, also no example text in a field. Words for screen readers (1 px wide), tooltips, names and
 * the ⓘ's About panel and footer (the disclaimer and the licence) do not count; neither does the
 * grown-ups' ☰ menu.
 */
export async function noWords(page, screen) {
  const words = await page.evaluate(() => {
    const out = [];
    const tiny = (el) => {
      for (let e = el; e && e !== document.body; e = e.parentElement) {
        const r = e.getBoundingClientRect();
        if (r.width <= 2 || r.height <= 2) return true;
      }
      return false;
    };
    const onScreen = (r) => r.width > 1 && r.height > 1 && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent.trim();
      const el = node.parentElement;
      if ([...text].length <= 3 || el.closest('#about-panel, #footer, .menu-panel')) continue;
      if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) || tiny(el)) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      if ([...range.getClientRects()].some(onScreen)) out.push(`${el.id ? `#${el.id}` : el.tagName.toLowerCase()}: ${text.slice(0, 60)}`);
    }
    for (const field of document.querySelectorAll('input[placeholder]:placeholder-shown')) {
      if (!field.checkVisibility() || !onScreen(field.getBoundingClientRect()) || [...field.placeholder].length <= 3) continue;
      if (getComputedStyle(field, '::placeholder').color !== 'rgba(0, 0, 0, 0)') out.push(`#${field.id} placeholder: ${field.placeholder}`);
    }
    return out;
  });
  expect(words, `${screen}: no words on the kids' screen`).toEqual([]);
}
