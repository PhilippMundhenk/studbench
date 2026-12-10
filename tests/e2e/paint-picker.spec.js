// Paint's colour picker (#152), with real touch on a phone, a tablet and a foldable, kids and grown-ups:
// Paint opens swatches at the context bar, a swatch paints the selection at once as one undo step and
// leaves the palette's colour (the one for new parts) alone; a tap outside, Escape and Back close it.
import { test, expect, axe, frames } from './fixtures.js';
import { start, noWords } from './guard.js';

const SIZES = { phone: [390, 844], tablet: [820, 1180], foldable: [884, 904] };

const editor = (page, fn, arg) => page.evaluate(fn, arg);
const at = (page, x, y, z) => editor(page, (p) => window.studbench.editor.screenPoint(p), { x, y, z });
const colourOf = (page, id) => editor(page, (i) => window.studbench.editor.model.get(i).colour, id);
const selection = (page) => editor(page, () => [...window.studbench.editor.state.selection].sort());

async function finger(page) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  return {
    async tap(x, y) { await send('touchStart', [[x, y]]); await send('touchEnd', []); await frames(page, 2); },
    async on(locator) { const b = await locator.boundingBox(); await this.tap(b.x + b.width / 2, b.y + b.height / 2); },
  };
}
const overlap = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** A point on the view that is free: the canvas itself, away from the picker, the bar and the parts. */
const freeSpot = (page) => page.evaluate(() => {
  const v = document.getElementById('scene').getBoundingClientRect();
  const { editor: ed } = window.studbench;
  const parts = ed.model.parts.map((p) => ed.screenPoint(p.position));
  for (let y = v.top + 20; y < v.bottom - 20; y += 16) for (let x = v.left + 20; x < v.right - 20; x += 16) {
    if (document.elementFromPoint(x, y)?.id !== 'scene') continue;
    if (parts.every((p) => Math.hypot(p.x - x, p.y - y) > 80)) return { x, y };
  }
  return null;
});

for (const [name, [width, height]] of Object.entries(SIZES)) {
  for (const kids of [true, false]) {
    test.describe(`${name}${kids ? ', kids' : ''}`, () => {
      test.use({ viewport: { width, height }, hasTouch: true, isMobile: true });

      test(`Paint opens a colour picker at the bar; a swatch paints at once, one undo step (#152, ${name}${kids ? ', kids' : ''})`, async ({ page }) => {
        await start(page, { kids });
        const touch = await finger(page);
        const palette = await page.locator('#colour-select').inputValue();
        // select the yellow plate by touch: its context bar appears
        const top = await at(page, 100, -8, 60);
        await touch.tap(top.x, top.y);
        await expect.poll(() => selection(page)).toEqual([5]);
        const paint = page.locator('#touch-bar [data-action="paint"]');
        await expect(paint).toBeVisible();
        await touch.on(paint);
        const picker = page.locator('#paint-picker');
        await expect(picker).toBeVisible();
        // inside the screen, beside the bar and the selection, the part's colour marked
        const box = await picker.boundingBox();
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.y).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
        expect(box.y + box.height).toBeLessThanOrEqual(height);
        expect(overlap(box, await page.locator('#touch-bar').boundingBox()), 'the picker covers the bar').toBe(false);
        expect(overlap(box, { x: top.x - 2, y: top.y - 2, width: 4, height: 4 }), 'the picker covers the selection').toBe(false);
        await expect(picker.locator('[aria-pressed="true"]')).toHaveAttribute('data-colour', '14');
        const swatches = picker.locator('.paint-swatch');
        if (kids) {
          await expect(swatches).toHaveCount(6);
          for (const s of await swatches.all()) expect(Math.min(...Object.values(await s.boundingBox()).slice(2))).toBeGreaterThanOrEqual(55.5); // 0.5 px tolerance (#176)
          await noWords(page, 'paint picker');
          await expect(picker.locator('.paint-more')).toHaveCount(0);
        } else {
          await expect(swatches).toHaveCount(6);
          await expect(picker.locator('[data-colour="1"]')).toHaveAttribute('title', 'Blue');
          await touch.on(picker.locator('.paint-more'));
          await expect(swatches).toHaveCount(12);
          await expect(picker.locator('.paint-more')).toHaveCount(0);
        }
        for (const theme of ['light', 'dark']) {
          await page.emulateMedia({ colorScheme: theme });
          await axe(page);
        }
        // blue: painted at once, the picker closes, the palette's colour for new parts stays
        await touch.on(picker.locator('[data-colour="1"]'));
        await expect.poll(() => colourOf(page, 5)).toBe(1);
        await expect(picker).toBeHidden();
        expect(await page.locator('#colour-select').inputValue()).toBe(palette);
        expect(await selection(page)).toEqual([5]);
        // one undo step brings the red back
        await page.locator('#undo').evaluate((b) => b.click());
        await expect.poll(() => colourOf(page, 5)).toBe(14);

        // a tap outside closes it without a change; it only closes (the selection stays)
        await expect(paint).toBeVisible();
        await touch.on(paint);
        await expect(picker).toBeVisible();
        const spot = await freeSpot(page);
        await touch.tap(spot.x, spot.y);
        await expect(picker).toBeHidden();
        expect(await colourOf(page, 5)).toBe(14);
        expect(await selection(page)).toEqual([5]);
        // the Paint button again closes it too, and so do Escape and Back
        await touch.on(paint);
        await expect(picker).toBeVisible();
        await touch.on(paint);
        await expect(picker).toBeHidden();
        await touch.on(paint);
        await expect(picker).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(picker).toBeHidden();
        expect(await selection(page)).toEqual([5]); // Escape closed the picker only
        await frames(page, 4);
        await touch.on(paint);
        await expect(picker).toBeVisible();
        await page.goBack();
        await expect(picker).toBeHidden();
        expect(await colourOf(page, 5)).toBe(14);
      });
    });
  }
}

test.describe('several parts', () => {
  test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: true });

  test('Paint paints every selected part, as one undo step; the picker marks no colour for a mixed selection (#152)', async ({ page }) => {
    await start(page);
    const touch = await finger(page);
    const red = await at(page, -70, -24, 0); // the left end of the first red brick
    await touch.tap(red.x, red.y);
    await expect.poll(() => selection(page)).toEqual([1]);
    await touch.on(page.locator('#touch-bar [data-action="more"]'));
    const yellow = await at(page, 100, -8, 60); // the yellow plate
    await touch.tap(yellow.x, yellow.y);
    await expect.poll(() => selection(page)).toEqual([1, 5]);
    await touch.on(page.locator('#touch-bar [data-action="paint"]'));
    const picker = page.locator('#paint-picker');
    await expect(picker).toBeVisible();
    await expect(picker.locator('[aria-pressed="true"]')).toHaveCount(0);
    // the colours used most in the model come first: red (2 parts), then yellow (2), then the palette's order
    expect(await picker.locator('.paint-swatch').evaluateAll((s) => s.slice(0, 2).map((b) => b.dataset.colour))).toEqual(['4', '14']);
    await touch.on(picker.locator('[data-colour="2"]'));
    await expect.poll(() => Promise.all([colourOf(page, 1), colourOf(page, 5)])).toEqual([2, 2]);
    await page.locator('#undo').evaluate((b) => b.click());
    await expect.poll(() => Promise.all([colourOf(page, 1), colourOf(page, 5)])).toEqual([4, 14]);
  });
});
