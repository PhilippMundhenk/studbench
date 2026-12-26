// Touch details (#139): every grown-up control is at least 48 px on a touch screen, the ☰ drawer and
// the File / Tools menus close on a tap outside and on Back, the first-start gesture help (pictures
// only in kids mode, again from the menu), and the kids PIN's OK stays above the on-screen keyboard.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, SIZE_TOLERANCE, atLeast, ready, axe, action, LOAD } from './fixtures.js';
import { FIXTURE_LIBRARY } from '../helpers/zip.js';
import { noWords } from './guard.js';

const KIDS = JSON.stringify({ active: 'p1', list: [{ id: 'main', name: 'Family', kids: false }, { id: 'p1', name: 'Mia', kids: true }] });
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const TABLET = { viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: true };

async function start(page, { kids = false, fresh = false, pin = false } = {}) {
  await page.route('**/ldraw/**', (route) => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname.replace(/^\/ldraw\//, ''));
    try {
      return route.fulfill({ status: 200, contentType: 'text/plain', body: readFileSync(join(FIXTURE_LIBRARY, path)) });
    } catch {
      return route.fulfill({ status: 404, body: 'Not found' });
    }
  });
  if (pin) {
    await page.route('**/config.json', (route) => route.fulfill({ json: { kids: { pin: 'set' } } }));
    await page.route('**/api/kids-pin', (route) => route.fulfill({ status: 403, json: { error: 'pin' } }));
  }
  if (kids) await page.addInitScript((k) => { if (!sessionStorage.getItem('kids-set')) { localStorage.setItem('studbench.profiles', k); sessionStorage.setItem('kids-set', '1'); } }, KIDS);
  // the first start: the gesture help has not been seen yet (the fixture marks it seen for every other test)
  if (fresh) await page.addInitScript(() => { if (!sessionStorage.getItem('fresh-set')) { localStorage.removeItem('studbench.gestureHelp'); sessionStorage.setItem('fresh-set', '1'); } });
  await ready(page);
  await expect(page.locator('html')).toHaveAttribute('data-library', 'server', LOAD);
}

/** Every visible control smaller than `min` px (a checkbox or radio counts with its label). */
const small = (page, min) => page.evaluate(({ least, tolerance }) => {
  const out = [];
  for (const el of document.querySelectorAll('button, a[href], input:not([type="hidden"]), select, summary')) {
    if (el.closest('.skip-link') || el.matches('p a, li a') || !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
    const target = el.matches('input[type="checkbox"], input[type="radio"]') ? (el.closest('label') ?? document.querySelector(`label[for="${el.id}"]`) ?? el) : el;
    const r = target.getBoundingClientRect();
    if (r.width <= 2 || r.height <= 2) continue; // words for screen readers only
    if (r.width < least - tolerance || r.height < least - tolerance) out.push(`${el.id || (el.getAttribute('aria-label') || el.textContent).trim().slice(0, 30)}: ${Math.round(r.width)} x ${Math.round(r.height)}`);
  }
  return out;
}, { least: min, tolerance: SIZE_TOLERANCE });

for (const [name, device] of [['phone', PHONE], ['tablet', TABLET]]) {
  test.describe(`on a ${name}`, () => {
    test.use(device);

    test(`every grown-up control is at least 48 px: the build view, the menu and the tool panels (#139, ${name})`, async ({ page }) => {
      await start(page);
      expect(await small(page, 48), 'build view').toEqual([]);
      await page.locator('.menu summary').click();
      await expect(page.locator('.menu-panel')).toBeVisible();
      expect(await small(page, 48), 'menu').toEqual([]);
      await page.locator('#menu-close').click();
      for (const [label, id] of [['Spin and video…', 'turntable-panel'], ['Baseplate…', 'baseplate-panel'], ['Check stability', 'stability-panel'], ['Instructions', 'steps-panel']]) {
        await action(page, label);
        await expect(page.locator(`#${id}`)).toBeVisible();
        expect(await small(page, 48), label).toEqual([]);
        await page.locator(`#${id} button[id$="-close"]`).first().click();
        await expect(page.locator(`#${id}`)).toBeHidden();
      }
    });
  });
}

test.describe('menus by touch', () => {
  test.use(TABLET);

  test('the ☰ drawer closes on a tap outside (the tap does nothing else) and on Back; Back is not used up (#139)', async ({ page }) => {
    await start(page);
    const menu = page.locator('.menu-panel');
    const length = await page.evaluate(() => history.length);
    await page.locator('.menu summary').tap();
    await expect(menu).toBeVisible();
    // a tap on the 3D view closes the drawer and neither places nor selects anything
    const box = await page.locator('#scene').boundingBox();
    await page.touchscreen.tap(box.x + 20, box.y + box.height - 20);
    await expect(menu).toBeHidden();
    expect(await page.evaluate(() => window.studbench.editor.model.size)).toBe(0);
    // its own step in the history is gone again, so the page's Back still leaves as before
    await expect.poll(() => page.evaluate(() => history.state?.studbench ?? null)).toBe(null);

    await page.locator('.menu summary').tap();
    await expect(menu).toBeVisible();
    await expect.poll(() => page.evaluate(() => history.state?.studbench ?? null)).toBe('open');
    await page.goBack();
    await expect(menu).toBeHidden();
    await expect(page.locator('html')).toHaveAttribute('data-ready', 'true'); // still the app, not the page before
    expect(await page.evaluate(() => history.length)).toBeGreaterThanOrEqual(length);

    // its ✕ still closes it, and takes the step away again
    await page.locator('.menu summary').tap();
    await page.locator('#menu-close').tap();
    await expect(menu).toBeHidden();
    await expect.poll(() => page.evaluate(() => history.state?.studbench ?? null)).toBe(null);
  });

  test('the File and Tools menus close on a tap outside and on Back (#139)', async ({ page }) => {
    await start(page);
    const file = page.locator('#file-menu-button');
    await file.tap();
    await expect(file).toHaveAttribute('aria-expanded', 'true');
    await page.goBack();
    await expect(file).toHaveAttribute('aria-expanded', 'false');
    // from one menu to the other: the step stays, one Back closes the second
    await file.tap();
    await page.locator('#tools-menu-button').tap();
    await expect(file).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#tools-menu-button')).toHaveAttribute('aria-expanded', 'true');
    await expect.poll(() => page.evaluate(() => history.state?.studbench ?? null)).toBe('open');
    await page.goBack();
    await expect(page.locator('#tools-menu-button')).toHaveAttribute('aria-expanded', 'false');
    // a tap outside
    await file.tap();
    const box = await page.locator('#scene').boundingBox();
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await expect(file).toHaveAttribute('aria-expanded', 'false');
    await expect.poll(() => page.evaluate(() => history.state?.studbench ?? null)).toBe(null);
  });
});

test.describe('the gesture help', () => {
  test.use(PHONE);

  test('opens once on the first start on a touch screen, with six moving pictures and words for today\'s gestures; ✓ closes it for good (#139, #240)', async ({ page }) => {
    await start(page, { fresh: true });
    const help = page.locator('#gesture-help');
    await expect(help).toBeVisible();
    await expect(help.locator('.gesture')).toHaveCount(6);
    await expect(help.locator('.gesture-caption').first()).toBeVisible();
    // press to aim and lift, holding still to look inside; the handles; the turn button and two fingers (#240)
    expect(await help.locator('.gesture').evaluateAll((list) => list.map((g) => g.dataset.gesture))).toEqual(['place', 'done', 'select', 'handles', 'turn', 'pinch']);
    await expect(help.locator('.gesture[data-gesture="place"]')).toHaveAttribute('aria-label', 'Press where it goes, lift to put it there; hold still to look inside a wall');
    await expect(help.locator('.gesture[data-gesture="handles"]')).toHaveAttribute('aria-label', 'Tap the arrows beside a part to move it one stud');
    await expect(help.locator('.gesture[data-gesture="turn"]')).toHaveAttribute('aria-label', 'Turn the view with the turn button or with two fingers');
    await expect(help.locator('.gesture[data-gesture="pinch"]')).toHaveAttribute('aria-label', 'Pinch to zoom, move two fingers to move the view');
    await expect(help.getByText(/one finger/i)).toHaveCount(0); // no one-finger turn any more
    expect(await help.locator('.finger').first().evaluate((f) => getComputedStyle(f).animationName)).toBe('gesture-tap');
    await expect(page.locator('#gesture-close')).toBeFocused();
    await axe(page);
    await page.locator('#gesture-close').tap();
    await expect(help).toBeHidden();
    expect(await page.evaluate(() => localStorage.getItem('studbench.gestureHelp'))).toBe('seen');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-ready', 'true', LOAD);
    await expect(help).toBeHidden();

    // again from the menu; Back closes it, so does a tap beside the card and Escape
    await page.locator('.menu summary').tap();
    await page.locator('#menu-gestures').tap();
    await expect(help).toBeVisible();
    await expect(page.locator('.menu-panel')).toBeHidden();
    await page.goBack();
    await expect(help).toBeHidden();
    await expect(page.locator('.menu summary')).toBeFocused();
    await page.locator('.menu summary').tap();
    await page.locator('#menu-gestures').tap();
    await expect(help).toBeVisible();
    await page.touchscreen.tap(5, 5); // the backdrop
    await expect(help).toBeHidden();
    await page.evaluate(() => window.studbench.gestureHelp.open());
    await page.keyboard.press('Escape');
    await expect(help).toBeHidden();
  });

  test('in kids mode it has pictures only, no words (#139)', async ({ page }) => {
    await start(page, { fresh: true, kids: true });
    await expect(page.locator('html')).toHaveAttribute('data-kids', 'true');
    const help = page.locator('#gesture-help');
    await expect(help).toBeVisible();
    await expect(help.locator('.gesture-picture')).toHaveCount(6);
    for (const picture of await help.locator('.gesture-picture').all()) await expect(picture).toBeVisible();
    await noWords(page, 'gesture help');
    atLeast((await page.locator('#gesture-close').boundingBox()).height, 56);
    await axe(page);
    await page.locator('#gesture-close').tap();
    await expect(help).toBeHidden();
  });

  test.describe('with a mouse', () => {
    test.use({ viewport: { width: 1280, height: 800 }, hasTouch: false, isMobile: false });
    test('it does not open by itself, the menu still shows it (#139)', async ({ page }) => {
      await start(page, { fresh: true });
      await expect(page.locator('#gesture-help')).toBeHidden();
      await page.locator('.menu summary').click();
      await page.locator('#menu-gestures').click();
      await expect(page.locator('#gesture-help')).toBeVisible();
      await page.locator('#gesture-close').click();
      await expect(page.locator('#gesture-help')).toBeHidden();
    });
  });
});

test.describe('the kids PIN and the on-screen keyboard', () => {
  test.use(PHONE);

  test('OK stays above the keyboard: the panel moves into the reduced visual viewport and back (#139)', async ({ page }) => {
    // a stand-in for the visual viewport, so the test can shrink it as an on-screen keyboard does
    await page.addInitScript(() => {
      const fake = new EventTarget();
      let covered = 0;
      Object.defineProperties(fake, {
        offsetTop: { value: 0 },
        offsetLeft: { value: 0 },
        scale: { value: 1 },
        width: { get: () => document.documentElement.clientWidth },
        height: { get: () => innerHeight - covered },
      });
      Object.defineProperty(window, 'visualViewport', { configurable: true, get: () => fake });
      window.keyboard = (height) => {
        covered = height;
        fake.dispatchEvent(new Event('resize'));
      };
    });
    await start(page, { kids: true, pin: true });
    await expect(page.locator('html')).toHaveAttribute('data-kids', 'true');
    // a grown-up thing asks for the PIN
    await page.evaluate(() => { window.studbench.pin.require(); }); // not awaited: it waits for the answer
    const panel = page.locator('#pin-panel');
    await expect(panel).toBeVisible();
    await expect(panel).toHaveAttribute('data-keyboard', 'false');
    // the keyboard comes up and covers the lower 480 px of the 844
    await page.evaluate(() => window.keyboard(480));
    await expect(panel).toHaveAttribute('data-keyboard', 'true');
    const free = 844 - 480;
    for (const id of ['pin-input', 'pin-ok', 'pin-cancel']) {
      const box = await page.locator(`#${id}`).boundingBox();
      expect(box.y, `${id} top`).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height, `${id} is above the keyboard`).toBeLessThanOrEqual(free);
      const top = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.id, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
      expect(top, `${id} is not covered`).toBe(id);
    }
    await axe(page);
    // the keyboard goes away: the panel goes back to its place
    await page.evaluate(() => window.keyboard(0));
    await expect(panel).toHaveAttribute('data-keyboard', 'false');
    expect(await panel.evaluate((p) => p.style.top)).toBe('');
    await page.locator('#pin-cancel').tap();
    await expect(panel).toBeHidden();
  });
});
