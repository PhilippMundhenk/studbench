// The compact bar, the hideable toolbar, palette and footer, full-screen building, icons and the
// profile pictures (#92, #100, #104): with a mouse on a desktop, and with real taps on a phone and
// a tablet, in normal and kids mode.
import { test, expect, ready, axe, action, menuItem } from './fixtures.js';
import { start } from './guard.js';

const html = (page) => page.locator('html');
const KIDS = JSON.stringify({ active: 'p1', list: [{ id: 'main', name: 'Family', kids: false }, { id: 'p1', name: 'Mia', kids: true }] });
const kidsProfile = (page) => page.addInitScript((k) => { if (!localStorage.getItem('studbench.profiles')) localStorage.setItem('studbench.profiles', k); }, KIDS);

test('File and Tools are compact menus: they open, close with Escape or a click elsewhere, and an action closes them', async ({ page }) => {
  await ready(page);
  const file = page.locator('#file-menu-button');
  const tools = page.locator('#tools-menu-button');
  await expect(menuItem(page, 'Gallery')).toBeHidden();
  await file.click();
  await expect(file).toHaveAttribute('aria-expanded', 'true');
  await expect(menuItem(page, 'New')).toBeFocused();
  await tools.click(); // one menu at a time
  await expect(file).toHaveAttribute('aria-expanded', 'false');
  await expect(menuItem(page, 'Instructions')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(tools).toHaveAttribute('aria-expanded', 'false');
  await expect(tools).toBeFocused();
  await file.click();
  await page.locator('#footer').click({ position: { x: 5, y: 5 } }); // somewhere else
  await expect(menuItem(page, 'Gallery')).toBeHidden();
  await action(page, 'Gallery');
  await expect(page.locator('#gallery-panel')).toBeVisible();
  await expect(file).toHaveAttribute('aria-expanded', 'false');
  await page.locator('#gallery-close').click();
  await expect(file).toBeFocused(); // the action sits in the closed menu: its button takes the focus
  // every action has an icon, a name and a tooltip
  for (const button of await page.locator('.toolbars .tool').all()) {
    await expect(button.locator('.icon')).toHaveCount(1);
    expect(await button.getAttribute('aria-label')).toBeTruthy();
    expect(await button.getAttribute('title')).toBeTruthy();
  }
  for (const theme of ['light', 'dark']) {
    await page.locator('.menu summary').click();
    await page.locator('#theme').selectOption(theme);
    await page.locator('.menu summary').click();
    await file.click();
    await axe(page);
    await page.keyboard.press('Escape');
  }
});

test('the toolbar, the parts and the footer hide, and each profile remembers it', async ({ page }) => {
  await ready(page);
  const height = () => page.locator('#workspace').evaluate((c) => c.getBoundingClientRect().height);
  const width = () => page.locator('#workspace').evaluate((c) => c.getBoundingClientRect().width);
  const [h0, w0] = [await height(), await width()];
  await page.locator('#toolbar-hide').click();
  await expect(page.locator('#toolbars')).toBeHidden();
  await expect(page.locator('#toolbar-show')).toBeFocused();
  await page.locator('#palette-hide').click();
  await expect(page.locator('#palette')).toBeHidden();
  await expect(page.locator('#palette-show')).toBeFocused();
  await page.locator('#footer-hide').click();
  await expect(page.locator('#footer')).toBeHidden();
  await expect(page.locator('#about-open')).toBeFocused();
  await expect.poll(height).toBeGreaterThan(h0);
  await expect.poll(width).toBeGreaterThan(w0);
  await page.reload();
  await expect(html(page)).toHaveAttribute('data-ready', 'true');
  await expect(page.locator('#toolbars')).toBeHidden();
  await expect(page.locator('#palette')).toBeHidden();
  await expect(page.locator('#footer')).toBeHidden();
  await axe(page);
  // the disclaimer and the parts licence stay one click away
  await page.locator('#about-open').click();
  const about = page.locator('#about-panel');
  await expect(about).toContainText('no relation to the LEGO Group');
  await expect(about.getByRole('link', { name: 'CC BY 4.0' })).toHaveAttribute('href', 'https://creativecommons.org/licenses/by/4.0/');
  await expect(page.locator('#about-close')).toBeFocused();
  await page.locator('#about-close').click();
  await expect(page.locator('#about-open')).toBeFocused();
  await page.locator('#about-open').click();
  await page.locator('#footer-show').click();
  await expect(page.locator('#footer')).toBeVisible();
  await expect(about).toBeHidden();
  await expect(page.locator('#scene')).toBeFocused(); // the ⓘ button went away with the footer
  await page.locator('#toolbar-show').click();
  await page.locator('#palette-show').click();
  await expect(page.locator('#toolbars')).toBeVisible();
  await expect(page.locator('#palette')).toBeVisible();
  // About from the menu, with Escape
  await page.locator('.menu summary').click();
  await page.locator('#menu-about').click();
  await expect(about).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(about).toBeHidden();
  await expect(page.locator('.menu summary')).toBeFocused();
});

test('another profile has its own layout', async ({ page }) => {
  await ready(page);
  await page.locator('#toolbar-hide').click();
  await page.locator('.menu summary').click();
  await page.getByLabel('Name of a new profile').fill('Mia');
  await page.getByRole('button', { name: 'Add profile' }).click();
  await expect(html(page)).toHaveAttribute('data-kids', 'true');
  await expect(page.locator('#toolbars')).toBeVisible();
  await page.locator('#profile-select').selectOption({ label: 'Family' });
  await expect(page.locator('#toolbars')).toBeHidden();
});

test('full-screen building: the button or F hides the bars, the build buttons float over the view', async ({ page }) => {
  await ready(page);
  const button = page.locator('#fullscreen');
  await button.click();
  await expect(html(page)).toHaveAttribute('data-fullscreen', 'true');
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await expect(button).toHaveAttribute('aria-label', 'Leave full screen');
  expect((await page.locator('header.bar').boundingBox()).width).toBeLessThanOrEqual(1); // only its heading is left, for screen readers
  await expect(page.locator('#footer')).toBeHidden();
  await expect(page.locator('#file-bar')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add part' })).toBeInViewport();
  await axe(page);
  // the browser's own way out (Escape); a headless browser may not have gone full screen at all
  await page.evaluate(() => (document.fullscreenElement ? document.exitFullscreen() : document.dispatchEvent(new Event('fullscreenchange'))));
  await expect(html(page)).toHaveAttribute('data-fullscreen', 'false');
  await page.locator('#scene').focus();
  await page.keyboard.press('f');
  await expect(html(page)).toHaveAttribute('data-fullscreen', 'true');
  await page.keyboard.press('F');
  await expect(html(page)).toHaveAttribute('data-fullscreen', 'false');
  await page.locator('#model-name').fill('ff'); // typing an f is no shortcut
  await expect(html(page)).toHaveAttribute('data-fullscreen', 'false');
});

test('full-screen building works without the Fullscreen API (iPhone Safari, plain http)', async ({ page }) => {
  await page.addInitScript(() => { delete Element.prototype.requestFullscreen; });
  await ready(page);
  await page.locator('#fullscreen').click();
  await expect(html(page)).toHaveAttribute('data-fullscreen', 'true');
  expect((await page.locator('header.bar').boundingBox()).width).toBeLessThanOrEqual(1); // only its heading is left, for screen readers
  await page.locator('#fullscreen').click();
  await expect(html(page)).toHaveAttribute('data-fullscreen', 'false');
  expect((await page.locator('header.bar').boundingBox()).width).toBeGreaterThan(100);
});

test('the bar shows the profile as a picture with its name as tooltip; a tap on it shows all profiles to switch', async ({ page }) => {
  await kidsProfile(page);
  await ready(page);
  const badge = page.locator('#profile-badge');
  await expect(badge).toHaveAttribute('aria-label', 'Profile: Mia (child). Switch profile');
  await badge.click();
  const grid = page.locator('#profiles-panel');
  await expect(grid).toBeVisible();
  await expect(grid.getByRole('button', { name: 'Mia' })).toBeFocused();
  await expect(grid.getByRole('button', { name: 'Mia' })).toHaveAttribute('aria-pressed', 'true');
  for (const choice of await grid.locator('.avatar-choice').all()) expect((await choice.boundingBox()).height).toBeGreaterThanOrEqual(56);
  await axe(page);
  await grid.getByRole('button', { name: 'Mia' }).click(); // the same profile: nothing changes
  await expect(grid).toBeHidden();
  await expect(badge).toBeFocused();
  await badge.click();
  await page.locator('#profiles-close').click();
  await expect(grid).toBeHidden();
  await badge.click();
  await grid.getByRole('button', { name: 'Family' }).click();
  await expect(html(page)).toHaveAttribute('data-kids', 'false');
  await expect(badge).toHaveAttribute('aria-label', 'Profile: Family. Switch profile');
  await expect(badge.locator('.profile-name')).toHaveText('Family');
  // a picture with a tooltip, not a word that reads like a link (#101); the name is for screen readers
  expect(await badge.locator('.profile-name').evaluate((e) => e.getBoundingClientRect().width)).toBeLessThanOrEqual(1);
  await expect(badge).toHaveAttribute('title', 'Profile: Family. Switch profile');
  await badge.click();
  await page.locator('.menu summary').click(); // the grid follows a change made elsewhere
  await page.locator('#profile-select').selectOption({ label: 'Mia' });
  await expect(page.locator('#profiles-grid [aria-pressed="true"]')).toHaveAttribute('aria-label', 'Mia');
});

test('kids mode: the actions are big colourful icons in the bar, no menus to open, words only as names', async ({ page }) => {
  await kidsProfile(page);
  await ready(page);
  await expect(page.locator('#file-menu-button')).toBeHidden();
  for (const name of ['New', 'Gallery', 'Undo', 'Redo', 'Turn', 'Delete', 'Add part']) {
    const button = page.getByRole('button', { name, exact: true });
    await expect(button).toBeVisible();
    const box = await button.boundingBox();
    expect(box.height).toBeGreaterThanOrEqual(56);
    expect(box.width).toBeGreaterThanOrEqual(56);
    expect(await button.locator('.label').evaluate((e) => e.getBoundingClientRect().width)).toBeLessThanOrEqual(1);
  }
  const colours = await page.locator('#file-new, #gallery-open, #undo, #delete-part').evaluateAll((els) => els.map((e) => getComputedStyle(e).backgroundColor));
  expect(new Set(colours).size).toBe(4);
  // grown-up actions stay away (#138): about 6–8 big actions are left
  for (const name of ['Save as PNG…', 'Save .ldr', 'Instructions', 'Check stability', 'Spin and video…', 'Baseplate…']) await expect(menuItem(page, name)).toBeHidden();
  await page.getByRole('button', { name: 'Gallery', exact: true }).click();
  await page.locator('#gallery-close').click();
  await expect(page.locator('#gallery-open')).toBeFocused();
  for (const theme of ['light', 'dark']) {
    await page.locator('.menu summary').click();
    await page.locator('#theme').selectOption(theme);
    await page.locator('.menu summary').click();
    await axe(page);
  }
});

for (const [name, viewport] of [['phone', { width: 390, height: 844 }], ['tablet', { width: 820, height: 1180 }], ['tablet in landscape', { width: 1180, height: 820 }]]) {
  test.describe(`by touch on a ${name}`, () => {
    test.use({ viewport, hasTouch: true, isMobile: viewport.width < 800 });

    test('menus, hiding the bars and full screen work with taps; targets are big enough', async ({ page }) => {
      await start(page); // with the parts library: on a phone its first-start panel takes the parts' place (#137)
      for (const button of await page.locator('#file-menu-button, #tools-menu-button, #build-bar .tool, .view-button:visible, #profile-badge').all()) {
        const box = await button.boundingBox();
        expect(box.height).toBeGreaterThanOrEqual(48);
        expect(box.width).toBeGreaterThanOrEqual(44);
      }
      await page.locator('#file-menu-button').tap();
      const gallery = menuItem(page, 'Gallery');
      await expect(gallery).toBeInViewport();
      expect((await gallery.boundingBox()).height).toBeGreaterThanOrEqual(48);
      await gallery.tap();
      await expect(page.locator('#gallery-panel')).toBeVisible();
      await page.locator('#gallery-close').tap();
      await page.locator('#toolbar-hide').tap();
      await expect(page.locator('#toolbars')).toBeHidden();
      await page.locator('#toolbar-show').tap();
      await expect(page.locator('#toolbars')).toBeVisible();
      await page.locator('#palette-hide').tap();
      await expect(page.locator('#palette')).toBeHidden();
      await page.locator('#palette-show').tap();
      await page.locator('#fullscreen').tap();
      await expect(html(page)).toHaveAttribute('data-fullscreen', 'true');
      await expect(page.getByRole('button', { name: 'Add part' })).toBeInViewport();
      await page.locator('#fullscreen').tap();
      await expect(html(page)).toHaveAttribute('data-fullscreen', 'false');
      await axe(page);
    });

    test('kids mode: big icons (56 px and more) and the profile pictures by touch', async ({ page }) => {
      await kidsProfile(page);
      await ready(page);
      for (const button of await page.locator('.toolbars .tool:visible').all()) {
        const box = await button.boundingBox();
        expect(box.height).toBeGreaterThanOrEqual(56);
        expect(box.width).toBeGreaterThanOrEqual(56);
      }
      await page.locator('#profile-badge').tap();
      await expect(page.locator('#profiles-panel')).toBeVisible();
      await page.locator('#profiles-close').tap();
      await expect(page.locator('#profiles-panel')).toBeHidden();
      await axe(page);
    });
  });
}

for (const [name, viewport, touch] of [['desktop', { width: 1280, height: 800 }, false], ['tablet', { width: 820, height: 1180 }, true], ['phone', { width: 390, height: 844 }, true]]) {
  test.describe(`the menu on a ${name}`, () => {
    test.use({ viewport, hasTouch: touch, isMobile: touch && viewport.width < 800 });

    test('is a drawer of the full height that is never cut off, also on a scrolled page', async ({ page }) => {
      await ready(page);
      await page.evaluate(() => { document.body.style.minHeight = '3000px'; }); // a page that scrolls on every screen
      await page.evaluate(() => window.scrollTo(0, 600));
      await page.locator('.menu summary').evaluate((s) => s.click()); // its button scrolled away with the page
      const panel = page.locator('.menu-panel');
      await expect(panel).toBeVisible();
      await expect(page.locator('#menu-close')).toBeInViewport({ ratio: 1 });
      await expect(page.locator('#menu-about')).toBeInViewport({ ratio: 1 });
      const box = await panel.boundingBox();
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height).toBeLessThanOrEqual(viewport.height + 1);
      expect(await panel.evaluate((p) => getComputedStyle(p).overflowY)).toBe('auto');
      // the drawer scrolls by itself to its last entry
      await page.locator('#library-change').scrollIntoViewIfNeeded();
      await expect(page.locator('#library-change')).toBeInViewport();
      await page.locator('#menu-close')[touch ? 'tap' : 'click']();
      await expect(panel).toBeHidden();
      await page.locator('.menu summary').evaluate((s) => s.click());
      await page.keyboard.press('Escape');
      await expect(panel).toBeHidden();
    });
  });
}
