import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, ready, axe } from './fixtures.js';
import { FIXTURE_LIBRARY } from '../helpers/zip.js';

async function start(page, { library = true } = {}) {
  if (library) {
    await page.route('**/ldraw/**', (route) => {
      const path = decodeURIComponent(new URL(route.request().url()).pathname.replace(/^\/ldraw\//, ''));
      try {
        return route.fulfill({ status: 200, contentType: 'text/plain', body: readFileSync(join(FIXTURE_LIBRARY, path)) });
      } catch {
        return route.fulfill({ status: 404, body: 'Not found' });
      }
    });
  }
  await ready(page);
  await expect(page.locator('html')).toHaveAttribute('data-library', library ? 'server' : 'none');
}

const parts = (page) => page.evaluate(() => window.studbench.editor.model.parts);
const drawn = (page) => page.evaluate(() => window.studbench.editor.objects.size);
const addParts = (page) => page.evaluate(() => {
  const { model } = window.studbench.editor;
  model.add({ part: '3001.dat', colour: 4, position: { x: 10, y: -24, z: 0 } });
  model.add({ part: '3023.dat', colour: 1, position: { x: -30, y: -8, z: 20 }, rotation: 1 });
});
const status = (page) => page.locator('#edit-status');
const OTHER = [
  '﻿0 Garage',
  '0 Name: garage.ldr',
  '0 Author: Someone Else',
  '0 !LDRAW_ORG Model',
  '1 15 0 -24 0 1 0 0 0 1 0 0 0 1 3001.DAT',
  '1 4 40 -24 0 1 0 0 0 1 0 0 0 1 9999.dat',
  '1 4 0 0 0 1 0 0 0 1 0 0 0 1 s\\3001s01.dat',
  '1 1 0 -8 40 1 0 0 0 1 0 0 0 1 3023.dat',
].join('\r\n');
const upload = (page, name, text) => page.locator('#file-input').setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from(text) });

test('the model is saved as .ldr and .mpd with header, colours and matrices', async ({ page }) => {
  await start(page);
  await addParts(page);
  await page.locator('#model-name').fill('Test house');
  await page.locator('summary[aria-label="Menu"]').click();
  await page.locator('#author-name').fill('A. Tester');
  await page.locator('#author-name').press('Tab');
  await page.locator('summary[aria-label="Menu"]').click();

  const [ldr] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save .ldr' }).click()]);
  expect(ldr.suggestedFilename()).toBe('Test-house.ldr');
  const text = readFileSync(await ldr.path(), 'utf8');
  expect(text.split('\n').slice(0, 3)).toEqual(['0 Test house', '0 Name: Test-house.ldr', '0 Author: A. Tester']);
  expect(text).toContain('1 4 10 -24 0 1 0 0 0 1 0 0 0 1 3001.dat');
  expect(text).toContain('1 1 -30 -8 20 0 0 1 0 1 0 -1 0 0 3023.dat');
  await expect(status(page)).toHaveText('Saved Test-house.ldr.');

  const [mpd] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save .mpd' }).click()]);
  expect(mpd.suggestedFilename()).toBe('Test-house.mpd');
  const mpdText = readFileSync(await mpd.path(), 'utf8');
  expect(mpdText.startsWith('0 FILE Test-house.ldr\n')).toBe(true);
  expect(mpdText.endsWith('0 NOFILE\n')).toBe(true);
});

test('a saved file opens again with the same parts', async ({ page }) => {
  await start(page);
  await addParts(page);
  const before = (await parts(page)).map((p) => ({ ...p, id: undefined }));
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save .ldr' }).click()]);
  const text = readFileSync(await download.path(), 'utf8');
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'New' }).click();
  await expect.poll(() => drawn(page)).toBe(0);
  await upload(page, 'again.ldr', text);
  await expect.poll(() => drawn(page)).toBe(2);
  expect((await parts(page)).map((p) => ({ ...p, id: undefined }))).toEqual(before);
  await expect(page.locator('#file-report')).toBeHidden();
});

test('a file from another editor opens; what cannot be shown is reported', async ({ page }) => {
  await start(page);
  await upload(page, 'garage.ldr', OTHER);
  await expect.poll(() => drawn(page)).toBe(2);
  await expect(page.locator('#model-name')).toHaveValue('Garage');
  await expect(status(page)).toContainText('Opened Garage: 2 parts, some left out');
  const report = page.locator('#file-report');
  await expect(report).toBeVisible();
  await expect(report).toContainText('9999.dat: it is not in the parts library');
  await expect(report).toContainText('s\\3001s01.dat (line 7): it is a sub-part or primitive');
  await axe(page);
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(report).toBeHidden();
});

test('a file dropped on the view opens, and too large or empty files are refused or said so', async ({ page }) => {
  await start(page);
  await page.evaluate((text) => {
    const data = new DataTransfer();
    data.items.add(new File([text], 'dropped.ldr', { type: 'text/plain' }));
    const area = document.getElementById('workspace');
    area.dispatchEvent(new DragEvent('dragover', { dataTransfer: data, bubbles: true, cancelable: true }));
    area.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
  }, '0 Dropped\n1 4 0 -24 0 1 0 0 0 1 0 0 0 1 3001.dat\n');
  await expect.poll(() => drawn(page)).toBe(1);
  await expect(page.locator('#model-name')).toHaveValue('Dropped');
  await page.evaluate(() => {
    const area = document.getElementById('workspace');
    area.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true }));
    area.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true }));
  });
  await page.locator('#file-input').setInputFiles({ name: 'big.ldr', mimeType: 'text/plain', buffer: Buffer.alloc(21 * 1000 * 1000, 32) });
  await expect(status(page)).toContainText('larger than 20 MB');
  await upload(page, 'empty.ldr', '0 Empty\n');
  await expect(status(page)).toHaveText('Empty has no parts.');
  expect(await drawn(page)).toBe(0);
});

test('the current model survives a reload', async ({ page }) => {
  await start(page);
  await page.locator('#model-name').fill('Kept house');
  await addParts(page);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('studbench.current')?.includes('3023.dat'))).toBe(true);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-library', 'server');
  await expect.poll(() => drawn(page)).toBe(2);
  await expect(page.locator('#model-name')).toHaveValue('Kept house');
});

test('models are kept in this browser, opened and removed', async ({ page }) => {
  await start(page);
  await page.locator('summary[aria-label="Menu"]').click();
  await expect(page.locator('#model-open')).toBeDisabled();
  await expect(page.locator('#model-list-hint')).toBeVisible();
  await addParts(page);
  await page.locator('#model-name').fill('Shelf');
  await page.locator('#model-keep').click();
  await expect(status(page)).toHaveText('Kept Shelf in this browser.');
  await expect(page.locator('#model-list')).toHaveValue('Shelf');
  await expect(page.locator('#model-list-hint')).toBeHidden();
  await page.evaluate(() => window.studbench.editor.model.clear());
  await expect.poll(() => drawn(page)).toBe(0);
  await page.locator('#model-open').click();
  await expect.poll(() => drawn(page)).toBe(2);
  page.once('dialog', (d) => d.dismiss());
  await page.locator('#model-remove').click();
  await expect(page.locator('#model-list')).toHaveValue('Shelf');
  page.once('dialog', (d) => d.accept());
  await page.locator('#model-remove').click();
  await expect(status(page)).toHaveText('Removed Shelf from this browser.');
  await expect(page.locator('#model-open')).toBeDisabled();
  await axe(page);
});

test('New asks before it throws parts away', async ({ page }) => {
  await start(page);
  await addParts(page);
  page.once('dialog', (d) => d.dismiss());
  await page.getByRole('button', { name: 'New' }).click();
  expect(await parts(page)).toHaveLength(2);
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'New' }).click();
  await expect.poll(() => drawn(page)).toBe(0);
  await expect(status(page)).toHaveText('New model.');
  await page.getByRole('button', { name: 'New' }).click(); // empty: no question
});

test('without the parts library a file cannot be opened and says why', async ({ page }) => {
  await start(page, { library: false });
  await upload(page, 'a.ldr', '0 A\n1 4 0 0 0 1 0 0 0 1 0 0 0 1 3001.dat\n');
  await expect(status(page)).toContainText('Get the parts library first');
});
