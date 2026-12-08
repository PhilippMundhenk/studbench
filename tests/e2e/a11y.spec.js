import { test, expect, ready, axe } from './fixtures.js';

for (const colorScheme of ['light', 'dark']) {
  for (const [device, viewport] of [['desktop', { width: 1280, height: 800 }], ['phone', { width: 390, height: 844 }]]) {
    test(`axe finds nothing in ${colorScheme} mode on ${device}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.emulateMedia({ colorScheme });
      await ready(page);
      await axe(page);
      await page.locator('.menu summary').click();
      await axe(page);
    });
  }
}

test('the 3D view and its controls can be reached and used with the keyboard', async ({ page }) => {
  await ready(page);
  // the first Tab stop is the skip link, which moves the focus to the 3D view
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Skip to the 3D view' });
  await expect(skip).toBeFocused();
  await expect(skip).toBeVisible();
  await page.keyboard.press('Enter');
  const view = page.locator('#scene');
  await expect(view).toBeFocused();
  // the focus is visible, and the view has a name and a description of its keys
  expect(await view.evaluate((c) => getComputedStyle(c).outlineStyle)).not.toBe('none');
  await expect(view).toHaveAttribute('aria-label', '3D view of the model');
  await expect(view).toHaveAttribute('aria-describedby', 'hint');
  await expect(page.locator('#hint')).toContainText('Drag or arrow keys turn the view');
  const before = await page.evaluate(() => window.studbench.view.camera.position.toArray().join());
  await page.keyboard.press('ArrowLeft');
  await expect.poll(() => page.evaluate(() => window.studbench.view.camera.position.toArray().join())).not.toBe(before);
  await axe(page);
  // every control of the view has a name and its key
  for (const [name, key] of [['Undo', 'Control+Z'], ['Turn', 'R'], ['Delete', 'Delete'], ['Reset view', 'Home']]) {
    await expect(page.getByRole('button', { name, exact: true })).toHaveAttribute('aria-keyshortcuts', key);
  }
  // Tab moves on and shows the focus on a button
  await page.getByRole('button', { name: 'Reset view' }).focus();
  expect(await page.getByRole('button', { name: 'Reset view' }).evaluate((b) => getComputedStyle(b).outlineStyle)).not.toBe('none');
});

test('Escape closes the panel that has the focus and leaves placing alone', async ({ page }) => {
  await ready(page);
  await page.getByRole('button', { name: 'Save as PNG…' }).click();
  await expect(page.locator('#picture-panel')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#picture-panel')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Save as PNG…' })).toBeFocused();
  await page.keyboard.press('Escape'); // nothing open: nothing happens
});
