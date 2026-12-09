// Phones held upright (#137): the page never scrolls, the 3D view is on top and the parts are a
// bottom sheet (peek, half, full) moved by its handle, with a tap or a drag. Choosing a part goes back
// to peek; hiding the parts enlarges the view; full screen still reaches them. Every panel is a sheet
// at the bottom that does not cover the view above it. The context bar, Done and the build buttons
// stay free in every state. Real touch events throughout.
import { test, expect, action, frames, LOAD } from './fixtures.js';
import { start, guard, noWords, openMenu, closeMenu } from './guard.js';

const html = (page) => page.locator('html');
const handle = (page) => page.locator('#palette-handle');

// real touch events through the browser
async function fingers(page) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  return {
    async tap(x, y) {
      await send('touchStart', [[x, y]]);
      await send('touchEnd', []);
    },
    async drag(x, y, dy) {
      await send('touchStart', [[x, y]]);
      for (let i = 1; i <= 10; i++) await send('touchMove', [[x, y + (dy * i) / 10]]);
      await send('touchEnd', []);
    },
  };
}

/** The document does not scroll: nothing is taller than the screen, also when something tries to scroll it. */
async function noScroll(page, what) {
  const moved = await page.evaluate(() => {
    const out = [];
    for (const el of [document.documentElement, document.body]) {
      if (el.scrollHeight > el.clientHeight + 1) out.push(`${el.tagName} is ${el.scrollHeight} px tall on ${el.clientHeight}`);
      if (el.scrollWidth > el.clientWidth + 1) out.push(`${el.tagName} is ${el.scrollWidth} px wide on ${el.clientWidth}`);
    }
    window.scrollTo(0, 10000);
    if (window.scrollY !== 0) out.push(`the page scrolled by ${window.scrollY} px`);
    window.scrollTo(0, 0);
    return out;
  });
  expect(moved, `${what}: the page does not scroll`).toEqual([]);
}

/** The share of the screen the 3D view covers. */
const viewShare = (page) => page.locator('#scene').evaluate((c) => {
  const r = c.getBoundingClientRect();
  const w = Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0));
  const h = Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0));
  return (w * h) / (innerWidth * innerHeight);
});

/** Every visible button of these bars is inside the screen and the topmost thing at its centre. */
async function free(page, selector, what) {
  const problems = await page.evaluate((s) => [...document.querySelectorAll(s)]
    .filter((b) => b.checkVisibility() && b.getBoundingClientRect().width > 2)
    .map((b) => {
      const r = b.getBoundingClientRect();
      const name = b.id || b.dataset.action;
      if (r.top < 0 || r.left < 0 || r.bottom > innerHeight + 1 || r.right > innerWidth + 1) return `${name} is outside the screen`;
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return top && b.contains(top) ? '' : `${name} is covered by ${top?.id || top?.className || top?.tagName}`;
    }).filter(Boolean), selector);
  expect(problems, what).toEqual([]);
}
const BARS = '#build-bar .tool, #touch-bar .touch-button, #place-done';

/** Taps the handle until the sheet is in `state`. */
async function sheetTo(page, state) {
  for (let i = 0; i < 3 && (await html(page).getAttribute('data-sheet')) !== state; i++) await handle(page).tap();
  await expect(html(page)).toHaveAttribute('data-sheet', state);
  await expect(handle(page)).toHaveAttribute('aria-expanded', String(state !== 'peek'));
}

/** A tap on the view until `read` gives `wanted` (a tap right after another may count as a double tap). */
async function tapUntil(touch, point, read, wanted) {
  await expect(async () => {
    if ((await read()) !== wanted) await touch.tap(point.x, point.y);
    expect(await read()).toBe(wanted);
  }).toPass({ timeout: 15000 });
}

const editor = (page, fn, arg) => page.evaluate(fn, arg);
const mode = (page) => editor(page, () => window.studbench.editor.state.mode);

/** A panel opens as a sheet at the bottom: the view above it is free, the parts and the build buttons wait. */
async function sheetPanel(page, id, kids) {
  const panel = page.locator(`#${id}`);
  await expect(panel).toBeVisible();
  // its pictures are drawn and loaded (an app signal, not a fixed wait, #140)
  await page.waitForFunction((panelId) => {
    const el = document.getElementById(panelId);
    return !el.querySelector('[data-preview="drawing"]') && [...el.querySelectorAll('img')].every((img) => img.hidden || !img.src || img.complete);
  }, id, LOAD);
  await frames(page, 2);
  const box = await panel.evaluate((p) => {
    const r = p.getBoundingClientRect();
    const view = document.getElementById('scene').getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, viewTop: view.top, viewBottom: view.bottom, height: innerHeight };
  });
  expect(Math.abs(box.bottom - box.height), `${id} stands on the bottom of the screen`).toBeLessThanOrEqual(1);
  expect(box.viewBottom, `${id} does not cover the view`).toBeLessThanOrEqual(box.top + 1);
  expect(box.viewBottom - box.viewTop, `${id} leaves the model in sight`).toBeGreaterThanOrEqual(150);
  await expect(page.locator('#palette')).toBeHidden();
  await expect(page.locator('#build-bar')).toBeVisible({ visible: id === 'library-panel' }); // the library is about no model
  await noScroll(page, id);
  await guard(page, id);
  if (kids) await noWords(page, id);
}

const SIZES = [['a phone', { width: 390, height: 844 }], ['a small phone', { width: 360, height: 780 }]];

for (const [where, viewport] of SIZES) {
  for (const kids of [false, true]) {
    test.describe(`on ${where}${kids ? ', kids mode' : ''}`, () => {
      test.use({ viewport, hasTouch: true, isMobile: true });

      test('one screen: the view on top, the parts as a sheet that a tap or a drag moves, Done and the bars always free', async ({ page }) => {
        test.setTimeout(120000);
        await start(page, { kids });
        const touch = await fingers(page);
        await expect(html(page)).toHaveAttribute('data-sheet', 'peek');
        await noScroll(page, 'start');
        const peekShare = await viewShare(page);
        expect(peekShare, 'the view covers at least 55 % of the screen').toBeGreaterThanOrEqual(0.55);
        // kids: the colours and the first row of tiles without scrolling; grown-ups: the first row of parts
        if (kids) await expect(page.locator('#colour-swatches .swatch').first()).toBeInViewport({ ratio: 1 });
        await expect(page.locator('#part-grid > li').first()).toBeInViewport({ ratio: 1 });
        await guard(page, 'peek');
        if (kids) await noWords(page, 'peek');

        // choosing a part: placing, with Done; in every state Done and the build buttons stay free
        if (kids) await page.locator('.group-tile[data-group="favourites"]').tap();
        await page.locator('.part-tile[data-part="3001.dat"]').first().tap();
        await expect.poll(() => mode(page), LOAD).toBe('placing'); // the ghost part is loaded
        await expect(page.locator('#place-done')).toBeVisible();
        for (const state of ['half', 'full', 'peek']) {
          await sheetTo(page, state);
          await noScroll(page, state);
          await free(page, BARS, `placing, sheet at ${state}`);
        }
        // a part chosen from a bigger sheet: back to peek, so the view is big for placing it
        await sheetTo(page, 'half');
        expect(await viewShare(page)).toBeLessThan(peekShare);
        await page.locator('.part-tile:not([data-part="3001.dat"])').first().tap(); // another part (the same one again would stop placing)
        await expect(html(page)).toHaveAttribute('data-sheet', 'peek');
        await expect.poll(() => mode(page), LOAD).toBe('placing'); // the ghost part is loaded
        await expect.poll(() => viewShare(page)).toBeCloseTo(peekShare, 2);
        await tapUntil(touch, await page.locator('#place-done').evaluate((b) => { const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }), () => mode(page), 'idle');

        // a part selected by a tap: its context bar and the build buttons stay free in every state
        const id = await editor(page, () => window.studbench.editor.model.parts[3].id); // the plate on top
        const spot = await editor(page, (i) => window.studbench.editor.screenPoint(window.studbench.editor.model.get(i).position), id);
        await tapUntil(touch, spot, () => editor(page, () => window.studbench.editor.state.selected), id);
        await expect(page.locator('#touch-bar')).toBeVisible();
        for (const state of ['half', 'full', 'peek']) {
          await sheetTo(page, state);
          await expect(async () => free(page, BARS, `a part selected, sheet at ${state}`)).toPass({ timeout: 5000 }); // the bar finds its new place
        }

        // a drag on the handle: the sheet follows the finger and snaps; a short move is a tap
        const grip = await handle(page).boundingBox();
        const x = grip.x + grip.width / 2;
        const y = grip.y + grip.height / 2;
        const peekHeight = (await page.locator('#palette').boundingBox()).height;
        await touch.drag(x, y, -(viewport.height * 0.5));
        await expect(html(page)).not.toHaveAttribute('data-sheet', 'peek');
        expect((await page.locator('#palette').boundingBox()).height).toBeGreaterThan(peekHeight + 100);
        await expect.poll(() => page.locator('#palette').getAttribute('style')).toBeFalsy(); // no height left from the drag
        await noScroll(page, 'after a drag up');
        const up = await handle(page).boundingBox();
        await touch.drag(up.x + up.width / 2, up.y + up.height / 2, viewport.height);
        await expect(html(page)).toHaveAttribute('data-sheet', 'peek');
        await handle(page).tap(); // a tap without a move is no drag
        await expect(html(page)).toHaveAttribute('data-sheet', 'half');
        await sheetTo(page, 'peek');

        // hiding the parts enlarges the view; full screen still reaches them
        await page.locator('#palette-hide').tap();
        await expect(page.locator('#palette')).toBeHidden();
        await expect.poll(() => viewShare(page)).toBeGreaterThan(peekShare + 0.15);
        await expect.poll(() => html(page).evaluate((h) => h.style.getPropertyValue('--sheet-h'))).toBe('0px');
        await free(page, '#build-bar .tool', 'the parts hidden');
        await page.locator('#palette-show').tap();
        await expect(page.locator('#palette')).toBeVisible();
        await page.locator('#fullscreen').tap();
        await expect(html(page)).toHaveAttribute('data-fullscreen', 'true');
        await expect(handle(page)).toBeInViewport({ ratio: 1 });
        await page.locator('.palette-scroll').evaluate((el) => { el.scrollTop = 0; }); // the taps above scrolled the list
        await expect(page.locator('#part-grid > li').first()).toBeInViewport({ ratio: 1 });
        expect(await viewShare(page)).toBeGreaterThan(peekShare);
        await sheetTo(page, 'half');
        await noScroll(page, 'full screen, half');
        await free(page, BARS, 'full screen, half');
        await sheetTo(page, 'peek');
        await guard(page, 'full screen');
        await page.locator('#fullscreen').tap();
        await expect(html(page)).toHaveAttribute('data-fullscreen', 'false');
      });

      test('every panel is a sheet at the bottom that leaves the view above it free', async ({ page }) => {
        test.setTimeout(120000);
        await start(page, { kids });
        const panels = kids
          ? [['Gallery', 'gallery-panel']]
          : [['Instructions', 'steps-panel'], ['Gallery', 'gallery-panel'], ['Check stability', 'stability-panel'], ['Spin and video…', 'turntable-panel'],
            ['Used vs. owned', 'owned-panel'], ['Baseplate…', 'baseplate-panel'], ['Save as PNG…', 'picture-panel']];
        for (const [name, id] of panels) {
          await action(page, name);
          await sheetPanel(page, id, kids);
          await page.locator(`#${id.replace(/-panel$/, '')}-close`).tap();
          await expect(page.locator(`#${id}`)).toBeHidden();
          await expect(page.locator('#palette')).toBeVisible();
          await expect(page.locator('#build-bar')).toBeVisible();
        }
        await page.locator('#profile-badge').tap();
        await sheetPanel(page, 'profiles-panel', kids);
        await page.locator('#profiles-close').tap();
        await page.locator('#about-open').tap();
        await sheetPanel(page, 'about-panel', false); // the disclaimer and the licence are words, also for kids
        await page.locator('#about-close').tap();
        if (!kids) {
          await openMenu(page);
          await page.locator('#library-change').click();
          await closeMenu(page);
          await sheetPanel(page, 'library-panel', kids);
          await page.locator('#library-close').tap();
        }
        // the view keeps its share once the panels are closed
        await expect(page.locator('#palette')).toBeVisible();
        expect(await viewShare(page)).toBeGreaterThanOrEqual(0.55);
        await noScroll(page, 'after the panels');
      });
    });
  }
}

test.describe('wider than a phone', () => {
  test.use({ viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: false });

  test('there is no sheet and no handle; narrowed to a phone, the parts become the sheet', async ({ page }) => {
    await start(page);
    await expect(handle(page)).toBeHidden();
    await expect.poll(() => html(page).evaluate((h) => h.style.getPropertyValue('--sheet-h'))).toBe('0px');
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(handle(page)).toBeVisible();
    await expect.poll(() => html(page).evaluate((h) => parseFloat(h.style.getPropertyValue('--sheet-h')))).toBeGreaterThan(100);
    await noScroll(page, 'narrowed to a phone');
  });
});

test.describe('with a mouse in a narrow window', () => {
  test.use({ viewport: { width: 400, height: 860 } });

  test('a drag of the handle moves the sheet, and the click after the drag is no tap; a click is', async ({ page }) => {
    await start(page);
    await expect(html(page)).toHaveAttribute('data-sheet', 'peek');
    const grip = await handle(page).boundingBox();
    const x = grip.x + grip.width / 2;
    const y = grip.y + grip.height / 2;
    await page.mouse.click(x, y, { button: 'right' }); // not a tap and not a drag
    await expect(html(page)).toHaveAttribute('data-sheet', 'peek');
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y - 120, { steps: 6 });
    await page.mouse.move(x, y - 400, { steps: 6 });
    await page.mouse.up();
    await expect(html(page)).toHaveAttribute('data-sheet', 'full');
    await page.locator('#palette-handle').press('Enter'); // the keyboard: the next state
    await expect(html(page)).toHaveAttribute('data-sheet', 'peek');
    await expect(handle(page)).toHaveAttribute('aria-label', 'Show more of the parts');
    await page.locator('#palette-handle').click();
    await page.locator('#palette-handle').click();
    await expect(html(page)).toHaveAttribute('data-sheet', 'full');
    await expect(handle(page)).toHaveAttribute('aria-label', 'Show less of the parts');
    await noScroll(page, 'a narrow window');
  });
});
