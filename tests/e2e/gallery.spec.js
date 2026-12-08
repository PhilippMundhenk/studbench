import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, ready, axe } from './fixtures.js';
import { FIXTURE_LIBRARY } from '../helpers/zip.js';

async function start(page) {
  await page.route('**/ldraw/**', (route) => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname.replace(/^\/ldraw\//, ''));
    try {
      return route.fulfill({ status: 200, contentType: 'text/plain', body: readFileSync(join(FIXTURE_LIBRARY, path)) });
    } catch {
      return route.fulfill({ status: 404, body: 'Not found' });
    }
  });
  await ready(page);
  await expect(page.locator('html')).toHaveAttribute('data-library', 'server');
  await page.evaluate(() => {
    const { model } = window.studbench.editor;
    model.add({ part: '3001.dat', colour: 4, position: { x: 0, y: -24, z: 0 } });
    model.add({ part: '3003.dat', colour: 1, position: { x: 100, y: -24, z: 0 } });
  });
  await expect.poll(() => page.evaluate(() => window.studbench.editor.objects.size)).toBe(2);
}

const cards = (page) => page.locator('#gallery-list li');
const names = (page) => page.locator('#gallery-list .gallery-name');
const status = (page) => page.locator('#gallery-status');
const size = (page) => page.evaluate(() => window.studbench.editor.model.size);

test('a kept model gets a thumbnail; it can be copied, renamed, opened and deleted with a question', async ({ page }) => {
  await start(page);
  await page.getByLabel('Model name').fill('House');
  await page.getByRole('button', { name: 'Gallery' }).click();
  await expect(page.locator('#gallery-empty')).toBeVisible();
  await page.getByRole('button', { name: 'Keep current' }).click();
  await expect(names(page)).toHaveText(['House']);
  await expect(page.locator('#gallery-empty')).toBeHidden();
  await expect(status(page)).toHaveText('');
  const img = cards(page).first().locator('img');
  await expect(img).toHaveAttribute('src', /^data:image\/png/);
  await expect(img).toHaveAttribute('alt', 'Picture of House');
  expect(await img.evaluate((i) => i.naturalWidth)).toBeGreaterThan(0);
  await axe(page);

  await page.getByRole('button', { name: 'Copy House', exact: true }).click();
  await expect(status(page)).toHaveText('Made a copy: House copy.');
  await expect(names(page)).toHaveText(['House', 'House copy']);
  await expect(cards(page).nth(1).locator('img')).toHaveAttribute('src', /^data:image\/png/);

  page.once('dialog', (dialog) => { expect(dialog.type()).toBe('prompt'); dialog.accept('House'); });
  await page.getByRole('button', { name: 'Rename House copy' }).click();
  await expect(status(page)).toHaveText('There is a model called House already.');
  page.once('dialog', (dialog) => dialog.accept('Tower'));
  await page.getByRole('button', { name: 'Rename House copy' }).click();
  await expect(status(page)).toHaveText('Renamed House copy to Tower.');
  await expect(names(page)).toHaveText(['House', 'Tower']);
  await expect(cards(page).nth(1).locator('img')).toHaveAttribute('src', /^data:image\/png/);
  page.once('dialog', (dialog) => dialog.dismiss());
  await page.getByRole('button', { name: 'Rename Tower' }).click();
  page.once('dialog', (dialog) => dialog.accept('Tower'));
  await page.getByRole('button', { name: 'Rename Tower' }).click();
  await expect(status(page)).toHaveText('The name is the same.');
  // the menu's list shows the same models
  await expect(page.locator('#model-list option')).toHaveText(['House', 'Tower']);

  // deleting asks first
  page.once('dialog', (dialog) => { expect(dialog.message()).toContain('Delete Tower'); dialog.dismiss(); });
  await page.getByRole('button', { name: 'Delete Tower' }).click();
  await expect(names(page)).toHaveText(['House', 'Tower']);
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Delete Tower' }).click();
  await expect(status(page)).toHaveText('Deleted Tower.');
  await expect(names(page)).toHaveText(['House']);
  expect(await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('studbench.thumbs'))))).toEqual(['House']);

  // opening replaces the model, after a question
  await page.evaluate(() => window.studbench.editor.model.add({ part: '3023.dat', colour: 2, position: { x: 300, y: -8, z: 0 } }));
  page.once('dialog', (dialog) => dialog.dismiss());
  await page.getByRole('button', { name: 'Open House' }).click();
  expect(await size(page)).toBe(3);
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Open House' }).click();
  await expect.poll(() => size(page)).toBe(2);
  await expect(page.locator('#gallery-panel')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Gallery' })).toBeFocused();
});

test('a model without a picture shows a placeholder, and the panel closes', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('studbench.models', JSON.stringify({ Old: '0 Old\n' })));
  await start(page);
  await page.getByRole('button', { name: 'Gallery' }).click();
  await expect(cards(page).first()).toContainText('No picture yet');
  for (const theme of ['light', 'dark']) {
    await page.locator('.menu summary').click();
    await page.locator('#theme').selectOption(theme);
    await page.locator('.menu summary').click();
    await axe(page);
  }
  await page.getByRole('button', { name: 'Close' }).first().click();
  await expect(page.locator('#gallery-panel')).toBeHidden();
});

test('the menu keeps a model with a thumbnail too, and each profile has its own gallery', async ({ page }) => {
  await start(page);
  await page.locator('.menu summary').click();
  await page.getByRole('button', { name: 'Keep current' }).first().click();
  await expect.poll(() => page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('studbench.thumbs') ?? '{}')))).toEqual(['Untitled model']);
  await page.getByLabel('Name of a new profile').fill('Mia');
  await page.getByRole('button', { name: 'Add profile' }).click();
  await page.locator('.menu summary').click();
  await page.getByRole('button', { name: 'Gallery' }).click();
  await expect(cards(page)).toHaveCount(0);
  await expect(page.locator('#gallery-empty')).toBeVisible();
});
