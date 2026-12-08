import { test, expect, ready } from './fixtures.js';

const background = (page) => page.evaluate(() => window.studbench.view.scene.background.getHexString());

test('the theme follows the system until the user picks one', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await ready(page);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'system');
  await expect(page.locator('html')).toHaveAttribute('data-effective-theme', 'dark');
  expect(await background(page)).toBe('1a1c20');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('html')).toHaveAttribute('data-effective-theme', 'light');
  await expect.poll(() => background(page)).toBe('e8ebf0');
});

test('the chosen theme is applied, stored and kept after a reload', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await ready(page);
  await page.locator('.menu summary').click();
  await page.getByLabel('Theme').selectOption('dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect.poll(() => background(page)).toBe('1a1c20');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-ready', 'true');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByLabel('Theme')).toHaveValue('dark');
  await page.locator('.menu summary').click();
  await page.getByLabel('Theme').selectOption('light');
  await expect(page.locator('html')).toHaveAttribute('data-effective-theme', 'light');
});

test('a stored value that is not a theme means System', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('studbench.theme', 'purple'));
  await ready(page);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'system');
});
