import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, ready } from './fixtures.js';
import { FIXTURE_LIBRARY } from '../helpers/zip.js';
import { createFakeServer, routeFake } from '../helpers/fake-shared.js';

async function start(page, server, config = { sharedModels: true }) {
  await page.route('**/config.json', (route) => route.fulfill({ json: config }));
  await page.route('**/ldraw/**', (route) => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname.replace(/^\/ldraw\//, ''));
    try {
      return route.fulfill({ status: 200, contentType: 'text/plain', body: readFileSync(join(FIXTURE_LIBRARY, path)) });
    } catch {
      return route.fulfill({ status: 404, body: 'Not found' });
    }
  });
  await routeFake(page, server);
  await ready(page);
  await expect(page.locator('html')).toHaveAttribute('data-library', 'server');
}
const add = (page, x = 0) => page.evaluate((px) => window.studbench.editor.model.add({ part: '3001.dat', colour: 4, position: { x: px, y: -24, z: 0 } }), x);

test('models kept on one device show up on another, and a model being edited is protected', async ({ page, browser }) => {
  const server = createFakeServer({ now: () => Math.floor(Date.now() / 1000) });
  page.on('dialog', (d) => d.accept());
  await start(page, server);
  await expect(page.locator('#shared-status')).toContainText('shared folder');
  await add(page);
  await page.locator('#model-name').fill('Red house');
  await page.locator('#model-keep').dispatchEvent('click');
  await expect(page.locator('#edit-status')).toContainText('Kept Red house in the shared folder');
  expect(Object.values(server.models.main).map((m) => m.name)).toEqual(['Red house']);
  expect(Object.values(server.models.main)[0].thumb).toMatch(/^data:image\/png/);

  // the second device has an empty browser; the first still holds the model, so it gets a copy
  const other = await browser.newContext();
  const second = await other.newPage();
  second.on('dialog', (d) => d.accept());
  await start(second, server);
  await second.locator('#gallery-open').click();
  await expect(second.locator('#gallery-list .gallery-name')).toHaveText(['Red house']);
  await second.getByRole('button', { name: 'Open Red house' }).click();
  await expect(second.locator('#edit-status')).toContainText('Red house is being edited on another device');
  await expect(second.locator('#model-name')).toHaveValue('Red house copy');
  expect(await second.evaluate(() => window.studbench.editor.model.size)).toBe(1);
  await second.locator('#model-keep').dispatchEvent('click');
  await expect(second.locator('#edit-status')).toContainText('Kept Red house copy in the shared folder');

  // the first device starts something new, which lets go; the second may now take the model
  await page.locator('#file-new').dispatchEvent('click');
  await page.locator('#gallery-open').click();
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(page.locator('#gallery-list .gallery-name')).toHaveText(['Red house', 'Red house copy']);
  await page.getByRole('button', { name: 'Open Red house', exact: true }).click();
  await expect(page.locator('#edit-status')).toContainText('Opened Red house');
  await second.locator('#model-name').fill('Red house');
  await second.locator('#model-keep').dispatchEvent('click');
  await expect(second.locator('#edit-status')).toContainText('being edited on another device');
  expect(Object.values(server.models.main).map((m) => m.name).sort()).toEqual(['Red house', 'Red house copy']);

  // a profile is shared too
  await page.locator('.menu summary').click();
  await page.getByLabel('Name of a new profile').fill('Mia');
  await page.getByRole('button', { name: 'Add profile' }).click();
  await expect(page.locator('#profile-status')).toContainText('Added the profile Mia');
  expect(server.profiles.map((p) => p.name)).toContain('Mia');
  await other.close();
});

test('without the folder the models stay in the browser and nothing is said', async ({ page }) => {
  const server = createFakeServer();
  await start(page, server, { sharedModels: false });
  await expect(page.locator('#shared-status')).toBeHidden();
  await add(page);
  await page.locator('#model-keep').dispatchEvent('click');
  await expect(page.locator('#edit-status')).toContainText('Kept Untitled model in this browser');
  expect(server.calls).toEqual([]);
});

test('an unreachable folder keeps models in the browser and says so', async ({ page }) => {
  const server = createFakeServer();
  server.down = true;
  await start(page, server);
  await expect(page.locator('#shared-status')).toContainText('cannot be reached');
  await add(page);
  await page.locator('#model-keep').dispatchEvent('click');
  await expect(page.locator('#edit-status')).toContainText('Kept Untitled model in this browser; it is sent to the shared folder');
});

test('Refresh in the gallery says when the folder cannot be reached', async ({ page }) => {
  const server = createFakeServer();
  server.down = true;
  await start(page, server);
  await page.locator('#gallery-open').click();
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(page.locator('#gallery-status')).toContainText('cannot be reached');
});
