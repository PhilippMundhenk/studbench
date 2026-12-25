import { test, expect, ready } from './fixtures.js';

test('without config.json the defaults apply and no link is shown', async ({ page }) => {
  await ready(page);
  const config = await page.evaluate(() => window.studbench.config);
  expect(config).toEqual({ mode: 'home', ldrawLibraryUrl: 'ldraw/', studstashUrl: '', sharedModels: true, kids: { pin: '' }, baseplate: '32x32', baseplateColour: 71, kidsAllParts: false, pictureWarmup: 'kids', ai: { liveReload: false, kids: false, pollSeconds: 3, chat: false } });
  await expect(page.locator('#studstash-link')).toBeHidden();
});

test('a Studstash address in config.json shows the link in the bar', async ({ page }) => {
  await page.route('**/config.json', (route) => route.fulfill({ json: { studstashUrl: 'http://studstash.example:8080/' } }));
  await ready(page);
  const link = page.locator('#studstash-link');
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute('href', 'http://studstash.example:8080/');
});

test('a javascript: address is never turned into a link', async ({ page }) => {
  await page.route('**/config.json', (route) => route.fulfill({ json: { studstashUrl: 'javascript:alert(1)' } }));
  await ready(page);
  await expect(page.locator('#studstash-link')).toBeHidden();
});

test('a broken config.json falls back to the defaults with a warning', async ({ page }) => {
  const messages = [];
  page.on('console', (msg) => { if (msg.type() === 'warning') messages.push(msg.text()); });
  await page.route('**/config.json', (route) => route.fulfill({ body: '{ not json', contentType: 'application/json' }));
  await ready(page);
  expect(await page.evaluate(() => window.studbench.config.ldrawLibraryUrl)).toBe('ldraw/');
  expect(messages.join('\n')).toContain('config.json could not be read');
});
