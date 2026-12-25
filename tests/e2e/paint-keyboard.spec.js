// Paint with mouse and keyboard (#178): the build bar's Paint button and the Tools menu open the same
// colour picker as the touch bar (#152), at the selection; P opens it from the keyboard, the arrow keys
// move between the swatches (the part behind stays where it is), Enter paints as one undo step and
// Escape closes it without a change.
import { test, expect, axe, action, frames } from './fixtures.js';
import { start } from './guard.js';

const editor = (page, fn, arg) => page.evaluate(fn, arg);
const at = (page, x, y, z) => editor(page, (p) => window.studbench.editor.screenPoint(p), { x, y, z });
const colourOf = (page, id) => editor(page, (i) => window.studbench.editor.model.get(i).colour, id);
const placeOf = (page, id) => editor(page, (i) => window.studbench.editor.model.get(i).position, id);
const selection = (page) => editor(page, () => [...window.studbench.editor.state.selection].sort());
const focused = (page) => page.evaluate(() => (document.activeElement?.closest('#paint-picker') ? document.activeElement.dataset.colour ?? 'more' : null));

test.describe('Paint with mouse and keyboard', () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test('the build bar, the Tools menu and P open the picker; arrows, Enter and Escape work it (#178)', async ({ page }) => {
    await start(page);
    const button = page.locator('#paint-part');
    const picker = page.locator('#paint-picker');
    await expect(button).toBeVisible();
    await expect(button).toBeDisabled(); // nothing selected
    await expect(page.locator('#paint-menu')).toBeDisabled();
    await page.keyboard.press('p');
    await expect(picker).toBeHidden();

    // the yellow plate by a click: Paint is there for it
    const plate = await at(page, 100, -8, 60);
    await page.mouse.click(plate.x, plate.y);
    await expect.poll(() => selection(page)).toEqual([5]);
    await expect(button).toBeEnabled();
    const where = await placeOf(page, 5);

    // the build bar's Paint: the picker at the selection, its colour marked and focused
    await button.click();
    await expect(picker).toBeVisible();
    const box = await picker.boundingBox();
    expect(plate.x < box.x || plate.x > box.x + box.width || plate.y < box.y || plate.y > box.y + box.height, 'the picker covers the selection').toBe(true);
    await expect(picker.locator('[aria-pressed="true"]')).toHaveAttribute('data-colour', '14');
    await expect.poll(() => focused(page)).toBe('14');
    for (const theme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme: theme });
      await axe(page);
    }
    // a click on a swatch paints at once, one undo step
    await picker.locator('[data-colour="1"]').click();
    await expect.poll(() => colourOf(page, 5)).toBe(1);
    await expect(picker).toBeHidden();
    await page.keyboard.press('Control+z');
    await expect.poll(() => colourOf(page, 5)).toBe(14);
    // the button again closes it
    await button.click();
    await expect(picker).toBeVisible();
    await button.click();
    await expect(picker).toBeHidden();

    // the keyboard: P opens it, arrows move between the swatches, Enter paints
    await page.locator('body').focus();
    await page.keyboard.press('p');
    await expect(picker).toBeVisible();
    await expect.poll(() => focused(page)).toBe('14');
    await page.keyboard.press('ArrowRight');
    const right = await focused(page);
    expect(right).not.toBe('14');
    await page.keyboard.press('ArrowLeft');
    await expect.poll(() => focused(page)).toBe('14');
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => focused(page)).toBe(right);
    await page.keyboard.press('Enter');
    await expect(picker).toBeHidden();
    await expect.poll(() => colourOf(page, 5)).toBe(Number(right));
    expect(await selection(page)).toEqual([5]);
    await page.keyboard.press('Control+z');
    await expect.poll(() => colourOf(page, 5)).toBe(14);

    // Escape closes it without a change and keeps the selection; P twice opens and closes it
    // (up and down move by a row and stay in the picker, also on its last row)
    await page.keyboard.press('p');
    await expect(picker).toBeVisible();
    for (const key of ['ArrowRight', 'ArrowDown', 'ArrowUp', 'ArrowDown']) {
      await page.keyboard.press(key);
      expect(await focused(page), key).not.toBeNull();
    }
    expect(await placeOf(page, 5), 'the arrows stay in the picker').toEqual(where);
    await page.keyboard.press('Escape');
    await expect(picker).toBeHidden();
    expect(await colourOf(page, 5)).toBe(14);
    expect(await selection(page)).toEqual([5]);
    await frames(page, 2);
    await page.keyboard.press('p');
    await expect(picker).toBeVisible();
    await page.keyboard.press('p');
    await expect(picker).toBeHidden();

    // the Tools menu's Paint: the same picker
    await action(page, 'Paint');
    await expect(picker).toBeVisible();
    await picker.locator('[data-colour="4"]').click();
    await expect.poll(() => colourOf(page, 5)).toBe(4);
    expect(await placeOf(page, 5)).toEqual(where);
  });
});
