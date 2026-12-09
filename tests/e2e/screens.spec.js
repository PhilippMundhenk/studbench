// The per-screen layout guard (#101): on a phone, a tablet (portrait and landscape) and a desktop, in
// normal and kids mode, every screen keeps each control free (nothing else on top of it, nothing cut
// off) and nothing is wider than the screen. It also checks that no internal key or placeholder shows
// as text and that axe is clean in light and dark; insecure.spec.js runs it over plain http.
import { test, expect, axe, action } from './fixtures.js';
import { start, guard, openMenu, closeMenu } from './guard.js';

/** Opens a panel by its action, guards it and closes it again. */
async function panel(page, actionName, id) {
  await action(page, actionName);
  await expect(page.locator(`#${id}`)).toBeVisible();
  await page.waitForTimeout(100); // the panel's pictures and lists are filled
  await guard(page, actionName);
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
