import { test, ready, axe } from './fixtures.js';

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
