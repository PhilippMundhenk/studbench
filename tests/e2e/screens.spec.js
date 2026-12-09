// The per-screen layout guard (#101): on a phone, a tablet (portrait and landscape) and a desktop, in
// normal and kids mode, every screen keeps each control free (nothing else on top of it, nothing cut
// off) and nothing is wider than the screen. It also checks that no internal key or placeholder shows
// as text, that axe is clean in light and dark, and the same over plain http on a LAN name.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test, expect, ready, axe, action } from './fixtures.js';
import { PORT } from '../../playwright.config.js';

// the demo library of the screenshots (hand-made parts with the palette's list of parts)
const LIBRARY = resolve(import.meta.dirname, '../../tools/demo-library');
const KIDS = JSON.stringify({ active: 'p1', list: [{ id: 'main', name: 'Family', kids: false }, { id: 'p1', name: 'Mia', kids: true }] });
const MODEL = [['3001.dat', 4, -40, -24, 0], ['3001.dat', 4, 40, -24, 0], ['3003.dat', 14, -20, -48, 0], ['3020.dat', 15, 0, -56, 0], ['3022.dat', 14, 100, -8, 60]]
  .map(([part, colour, x, y, z]) => ({ part, colour, position: { x, y, z } }));

async function start(page, { library = true, kids = false } = {}) {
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
async function guard(page, screen) {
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
      const r = el.getBoundingClientRect();
      if (r.left < -1 || r.right > vw + 1) { out.push(`${name(el)} is cut off at the side (${Math.round(r.left)}..${Math.round(r.right)} of ${vw})`); continue; }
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

/** Opens a panel by its action, guards it and closes it again. */
async function panel(page, actionName, id) {
  await action(page, actionName);
  await expect(page.locator(`#${id}`)).toBeVisible();
  await page.waitForTimeout(100); // the panel's pictures and lists are filled
  await guard(page, actionName);
  await page.locator(`#${id.replace(/-panel$/, '')}-close`).click();
  await expect(page.locator(`#${id}`)).toBeHidden();
}

/** Opens the ☰ drawer unless it is open. */
async function openMenu(page) {
  if (!(await page.locator('.menu-panel').isVisible())) await page.locator('.menu summary').click();
  await expect(page.locator('.menu-panel')).toBeVisible();
}
const closeMenu = async (page) => { if (await page.locator('.menu-panel').isVisible()) await page.locator('.menu summary').click(); };

async function axeBoth(page) {
  for (const colorScheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.emulateMedia({ colorScheme: 'light' });
}

const SCREENS = [
  ['a phone', { width: 390, height: 844 }, true],
  ['a tablet', { width: 820, height: 1180 }, true],
  ['a tablet in landscape', { width: 1180, height: 820 }, true],
  ['a desktop', { width: 1280, height: 800 }, false],
];

for (const [where, viewport, touch] of SCREENS) {
  test.describe(`on ${where}`, () => {
    test.use({ viewport, hasTouch: touch, isMobile: touch && viewport.width < 800 });

    test('every screen keeps its controls free and fits the width', async ({ page }) => {
      await start(page);
      await guard(page, 'build view');
      await expect(page.getByRole('button', { name: 'Add part' })).toBeVisible();
      await axeBoth(page);
      for (const menu of ['#file-menu-button', '#tools-menu-button']) {
        await page.locator(menu).click();
        await guard(page, `${menu} open`);
        await page.keyboard.press('Escape');
      }
      await openMenu(page);
      await guard(page, 'menu');
      await page.locator('#menu-about').click();
      await expect(page.locator('#about-panel')).toBeVisible();
      await closeMenu(page);
      await guard(page, 'About');
      await page.locator('#about-close').click();
      await openMenu(page);
      await page.locator('#library-change').click();
      await expect(page.locator('#library-panel')).toBeVisible();
      await closeMenu(page);
      await guard(page, 'parts library');
      await page.locator('#library-close').click();
      for (const [name, id] of [['Gallery', 'gallery-panel'], ['Used vs. owned', 'owned-panel'], ['Instructions', 'steps-panel'],
        ['Baseplate…', 'baseplate-panel'], ['Check stability', 'stability-panel'], ['Spin and video…', 'turntable-panel'], ['Save as PNG…', 'picture-panel']]) {
        await panel(page, name, id);
      }
      await page.locator('#profile-badge').click();
      await guard(page, 'profiles');
      await page.locator('#profiles-close').click();
      await page.locator('#fullscreen').click();
      await guard(page, 'full screen');
      await expect(page.getByRole('button', { name: 'Add part' })).toBeInViewport({ ratio: 1 });
      await page.locator('#fullscreen').click();
    });

    test('kids mode: every screen keeps its big icons free, with no words on the build screen', async ({ page }) => {
      await start(page, { kids: true });
      await guard(page, 'kids build view');
      // the words that are left are names for screen readers and tooltips
      for (const hidden of ['#model-name', '#parts-list', '.palette-title', '#part-count']) {
        const box = await page.locator(hidden).boundingBox();
        expect(box === null || box.width <= 1, `${hidden} is not shown in kids mode`).toBe(true);
      }
      for (const control of await page.locator('.toolbars .tool:visible, .kids-crumb:visible, .swatch:visible, .group-tile, .view-button:visible, #footer-hide').all()) {
        const box = await control.boundingBox();
        expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(56);
      }
      await axeBoth(page);
      await page.locator('.group-tile[data-group="bricks"]').click();
      await expect(page.locator('.part-tile').first()).toBeVisible();
      await guard(page, 'kids group of bricks');
      await page.locator('#kids-find').click();
      await guard(page, 'kids search');
      await page.locator('#kids-home').click();
      for (const [name, id] of [['Gallery', 'gallery-panel'], ['Instructions', 'steps-panel'], ['Baseplate…', 'baseplate-panel']]) {
        await panel(page, name, id);
      }
      await page.locator('#profile-badge').click();
      await guard(page, 'kids profiles');
      await page.locator('#profiles-close').click();
    });

    test('the first start without a parts library keeps the parts list and the view buttons free', async ({ page }) => {
      await start(page, { library: false });
      await expect(page.locator('#library-panel')).toBeVisible();
      await guard(page, 'first start');
      await expect(page.locator('#parts-list summary')).toBeVisible();
      await axeBoth(page);
    });
  });
}

test.describe('over plain http on a LAN name', () => {
  test.use({
    baseURL: `http://studbench.test:${PORT}`,
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--host-resolver-rules=MAP studbench.test 127.0.0.1'] },
  });

  test('the phone screens are the same, and the menu says what needs https', async ({ page }) => {
    await start(page);
    expect(await page.evaluate(() => window.isSecureContext)).toBe(false);
    await guard(page, 'build view over http');
    await openMenu(page);
    await expect(page.locator('#http-note')).toBeVisible();
    await guard(page, 'menu over http');
  });
});
