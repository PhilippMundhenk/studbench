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
}

const size = (page) => page.evaluate(() => window.studbench.editor.model.size);
const drawn = (page) => page.evaluate(() => window.studbench.editor.objects.size);
const add = (page, x) => page.evaluate((px) => window.studbench.editor.model.add({ part: '3001.dat', colour: 4, position: { x: px, y: -24, z: 0 } }), x);

test('the buttons undo and redo changes and are disabled when there is nothing to do', async ({ page }) => {
  await start(page);
  const undo = page.getByRole('button', { name: 'Undo' });
  const redo = page.getByRole('button', { name: 'Redo' });
  await expect(undo).toBeDisabled();
  await expect(redo).toBeDisabled();
  await add(page, 0);
  await expect(undo).toBeEnabled();
  await undo.click();
  await expect(page.locator('#edit-status')).toHaveText('Undid placing Brick 2 x 4, Red.');
  await expect.poll(() => drawn(page)).toBe(0);
  await expect(undo).toBeDisabled();
  await redo.click();
  await expect(page.locator('#edit-status')).toHaveText('Redid placing Brick 2 x 4, Red.');
  await expect.poll(() => drawn(page)).toBe(1);
  await expect(redo).toBeDisabled();
  await axe(page);
});

test('Ctrl+Z, Ctrl+Shift+Z and Ctrl+Y work; typing in a field keeps its own undo', async ({ page }) => {
  await start(page);
  await add(page, 0);
  await add(page, 100);
  await page.keyboard.press('Control+z');
  expect(await size(page)).toBe(1);
  await page.keyboard.press('Control+Shift+Z');
  expect(await size(page)).toBe(2);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+y');
  expect(await size(page)).toBe(2);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expect(page.locator('#edit-status')).toHaveText('Nothing to undo.');
  await add(page, 0);
  await page.getByLabel('Search').fill('brick');
  await page.getByLabel('Search').press('Control+z');
  expect(await size(page)).toBe(1);
});

test('undo covers moving and deleting by keys, and New empties the history', async ({ page }) => {
  await start(page);
  await add(page, 0);
  await expect.poll(() => drawn(page)).toBe(1); // its size is known once it is drawn
  await page.evaluate(() => window.studbench.editor.select(1));
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => page.evaluate(() => window.studbench.editor.model.get(1).position.x)).toBe(20);
  await page.keyboard.press('Delete');
  expect(await size(page)).toBe(0);
  await page.keyboard.press('Control+z');
  await expect.poll(() => size(page)).toBe(1);
  await page.keyboard.press('Control+z');
  await expect.poll(() => page.evaluate(() => window.studbench.editor.model.get(1).position.x)).toBe(0);
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'New' }).click();
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
});
