// The per-screen layout guard (#101): on a phone, a tablet (portrait and landscape) and a desktop, in
// normal and kids mode, every screen keeps each control free (nothing else on top of it, nothing cut
// off) and nothing is wider than the screen. It also checks that no internal key or placeholder shows
// as text and that axe is clean in light and dark; insecure.spec.js runs it over plain http.
// Short and touch screens (#131): the 3D view covers at least 55 % of every screen, the first part
// card shows without scrolling on everything wider than a phone, the footer is the ⓘ button on touch
// screens and in kids mode, and kids mode's panels have icons, not buttons with words.
// Kids mode without words (#138): no visible text longer than 3 characters on the build screen and
// the kids' panels, seven big actions with the build buttons in one row.
// Phones held upright (#137): no page scroll, the kids' first colour and tile without scrolling, and
// every panel a sheet at the bottom that leaves the view above it free.
// Touch bars without overlap (#215): the bars over the view never overlap and leave at least 55 % of the
// 3D view free, with nothing selected, with a part selected by touch and while placing.
import { test, expect, atLeast, axe, action, frames } from './fixtures.js';
import { start, guard, noWords, openMenu, closeMenu, freeView, touchBars } from './guard.js';

/** Opens a panel by its action, guards it and closes it again. */
async function panel(page, actionName, id) {
  await action(page, actionName);
  await expect(page.locator(`#${id}`)).toBeVisible();
  // the panel's pictures are drawn and loaded (#140: a signal, not a fixed wait)
  await page.waitForFunction((panelId) => {
    const el = document.getElementById(panelId);
    return !el.querySelector('[data-preview="drawing"]') && [...el.querySelectorAll('img')].every((img) => img.hidden || !img.src || img.complete);
  }, id);
  await frames(page, 2);
  await guard(page, actionName);
  if (page.viewportSize().width <= 700) await asSheet(page, id);
  if (await page.locator('html[data-kids="true"]').count()) {
    await noWords(page, actionName);
    // kids mode: every button is an icon, a colour, a picture or a plate drawn to scale (#131)
    const words = await page.locator(`#${id} button:visible`).evaluateAll((buttons) => buttons
      .filter((b) => b.getBoundingClientRect().width > 2 && !b.matches('.tool, .swatch, .plate-size, .avatar-choice'))
      .map((b) => b.id || b.textContent.trim()));
    expect(words, `${actionName}: buttons with words in kids mode`).toEqual([]);
  }
  await page.locator(`#${id.replace(/-panel$/, '')}-close`).click();
  await expect(page.locator(`#${id}`)).toBeHidden();
}

async function axeBoth(page) {
  for (const colorScheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.emulateMedia({ colorScheme: 'light' });
}

/**
 * The 3D view covers at least 55 % of the screen and the first part card shows without scrolling (#131).
 * A phone held upright (#137): the page never scrolls, and kids see the first colour too.
 */
async function viewFirst(page, viewport, kids = false) {
  const share = await page.locator('#scene').evaluate((c) => {
    const r = c.getBoundingClientRect();
    const w = Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0));
    const h = Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0));
    return (w * h) / (innerWidth * innerHeight);
  });
  expect(share, 'the 3D view covers at least 55 % of the screen').toBeGreaterThanOrEqual(0.55);
  await expect(page.locator('#part-grid > li').first()).toBeInViewport({ ratio: 1 });
  if (viewport.width > 700) return;
  expect(await page.evaluate(() => [document.documentElement, document.body].every((el) => el.scrollHeight <= el.clientHeight + 1)), 'the page does not scroll').toBe(true);
  if (kids) await expect(page.locator('#colour-swatches .swatch').first()).toBeInViewport({ ratio: 1 });
}

/** A phone held upright (#137): an open panel is a sheet at the bottom that leaves the view above it free. */
async function asSheet(page, id) {
  const box = await page.locator(`#${id}`).evaluate((p) => {
    const r = p.getBoundingClientRect();
    const view = document.getElementById('scene').getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, viewBottom: view.bottom, viewHeight: view.height, scrolls: document.documentElement.scrollHeight > innerHeight + 1 };
  });
  expect(Math.round(box.bottom), `${id} stands on the bottom of the screen`).toBe(page.viewportSize().height);
  expect(box.viewBottom, `${id} does not cover the view`).toBeLessThanOrEqual(box.top + 1);
  expect(box.viewHeight, `${id} leaves the model in sight`).toBeGreaterThanOrEqual(150);
  expect(box.scrolls, `${id}: the page does not scroll`).toBe(false);
}

const SCREENS = [
  ['a phone', { width: 390, height: 844 }, true],
  ['a small phone', { width: 360, height: 780 }, true],
  ['a tablet', { width: 820, height: 1180 }, true],
  ['a tablet in landscape', { width: 1180, height: 820 }, true],
  ['a phone in landscape', { width: 844, height: 390 }, true],
  ['an open foldable in landscape', { width: 889, height: 560 }, true],
  ['an open foldable', { width: 884, height: 904 }, true],
  ['a desktop', { width: 1280, height: 800 }, false],
];

for (const [where, viewport, touch] of SCREENS) {
  test.describe(`on ${where}`, () => {
    test.use({ viewport, hasTouch: touch, isMobile: touch && (viewport.width < 800 || viewport.height < 500) });

    test('every screen keeps its controls free and fits the width', async ({ page }) => {
      await start(page);
      await viewFirst(page, viewport); // before the guard, which scrolls the palette to reach every card
      await guard(page, 'build view');
      if (touch) await touchBars(page, 'build view');
      else await freeView(page, 'build view');
      await expect(page.getByRole('button', { name: 'Add part' })).toBeVisible();
      // touch screens: the footer is the ⓘ button; a desktop shows it until it is hidden (#131)
      await expect(page.locator('#footer')).toBeVisible({ visible: !touch });
      await expect(page.locator('#about-open')).toBeVisible({ visible: touch });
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
      await viewFirst(page, viewport, true); // before the guard, which scrolls the palette to reach every card
      await guard(page, 'kids build view');
      await noWords(page, 'kids build view');
      if (touch) await touchBars(page, 'kids build view');
      else await freeView(page, 'kids build view');
      // about 6–8 big actions (#138): the grown-ups' tools are not in the kids' bars; on touch Turn and
      // Delete are in the context bar at the part (#215)
      const actions = await page.locator('.toolbars .tool:visible').evaluateAll((tools) => tools.map((b) => b.id));
      expect(actions).toEqual(touch ? ['file-new', 'gallery-open', 'undo', 'redo', 'add-part'] : ['file-new', 'gallery-open', 'undo', 'redo', 'rotate-part', 'delete-part', 'add-part']);
      // the build buttons in one row (one button high plus the bar's padding)
      const row = await page.locator('#build-bar').evaluate((bar) => [bar.getBoundingClientRect().height, bar.querySelector('#undo').getBoundingClientRect().height]);
      expect(row[0], 'the kids build bar is one row').toBeLessThan(row[1] * 2);
      // the footer is the ⓘ button; the disclaimer and the parts licence are one tap away (#131)
      await expect(page.locator('#footer')).toBeHidden();
      await page.locator('#about-open').click();
      await expect(page.locator('#about-panel')).toContainText('no relation to the LEGO Group');
      await expect(page.locator('#about-panel').getByRole('link', { name: 'CC BY 4.0' })).toBeVisible();
      await page.locator('#about-close').click();
      // the words that are left are names for screen readers and tooltips
      for (const hidden of ['#model-name', '#parts-list', '.palette-title', '#part-count']) {
        const box = await page.locator(hidden).boundingBox();
        expect(box === null || box.width <= 1, `${hidden} is not shown in kids mode`).toBe(true);
      }
      for (const control of await page.locator('.toolbars .tool:visible, .kids-crumb:visible, .swatch:visible, .group-tile, .view-button:visible, #about-open').all()) {
        const box = await control.boundingBox();
        atLeast(Math.min(box.width, box.height), 56);
      }
      await axeBoth(page);
      await page.locator('.group-tile[data-group="bricks"]').click();
      await expect(page.locator('.part-tile').first()).toBeVisible();
      await guard(page, 'kids group of bricks');
      await noWords(page, 'kids group of bricks');
      await page.locator('#kids-find').click();
      await guard(page, 'kids search');
      await noWords(page, 'kids search');
      await page.locator('#part-search').fill('zzzz'); // nothing found: a sign, not a sentence
      await expect(page.locator('#part-empty')).toBeVisible();
      await noWords(page, 'kids search without a match');
      await page.locator('#kids-home').click();
      await panel(page, 'Gallery', 'gallery-panel');
      await page.locator('#profile-badge').click();
      await guard(page, 'kids profiles');
      await noWords(page, 'kids profiles');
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
