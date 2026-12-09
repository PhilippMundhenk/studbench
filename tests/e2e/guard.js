// The per-screen layout guard (#101), shared by screens.spec.js and insecure.spec.js.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, ready } from './fixtures.js';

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
  await expect(page.locator('html')).toHaveAttribute('data-library', library ? 'server' : 'none');
  if (!library) return;
  await page.evaluate((parts) => parts.forEach((p) => window.studbench.editor.model.add(p)), MODEL);
  await expect.poll(() => page.evaluate(() => window.studbench.editor.objects.size)).toBe(MODEL.length);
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
