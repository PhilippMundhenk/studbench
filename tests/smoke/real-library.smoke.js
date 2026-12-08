// The real container after a download through its own script, over plain http (#95).
import { test, expect } from '@playwright/test';

test('the downloaded library loads over plain http and a part can be placed', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.goto('./');
  expect(await page.evaluate(() => window.isSecureContext)).toBe(false);
  await expect(page.locator('html')).toHaveAttribute('data-library', 'server', { timeout: 30000 });
  await page.locator('.part-tile[data-part="3001.dat"]').click();
  await expect.poll(() => page.evaluate(() => window.studbench.editor.state.mode === 'placing' && !!window.studbench.editor.state.ghost)).toBe(true);
  const p = await page.evaluate(() => window.studbench.editor.screenPoint({ x: 5, y: 0, z: 5 }));
  await page.mouse.move(p.x, p.y, { steps: 2 });
  await expect(page.locator('#ghost-status')).toHaveText('fits here');
  await page.mouse.down();
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => window.studbench.editor.objects.size)).toBe(1);
  expect(errors).toEqual([]);
});
