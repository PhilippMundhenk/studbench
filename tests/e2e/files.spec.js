import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, ready, axe, action, answer, LOAD, drawn } from './fixtures.js';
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
  await expect(page.locator('html')).toHaveAttribute('data-library', library ? 'server' : 'none', LOAD);
}

const parts = (page) => page.evaluate(() => window.studbench.editor.model.parts);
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
  '0 !THEME Town',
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

  const [ldr] = await Promise.all([page.waitForEvent('download'), action(page, 'Save .ldr')]);
  expect(ldr.suggestedFilename()).toBe('Test-house.ldr');
  const text = readFileSync(await ldr.path(), 'utf8');
  expect(text.split('\n').slice(0, 3)).toEqual(['0 Test house', '0 Name: Test-house.ldr', '0 Author: A. Tester']);
  expect(text).toContain('1 4 10 -24 0 1 0 0 0 1 0 0 0 1 3001.dat');
  expect(text).toContain('1 1 -30 -8 20 0 0 1 0 1 0 -1 0 0 3023.dat');
  await expect(status(page)).toHaveText('Saved Test-house.ldr.');

  const [mpd] = await Promise.all([page.waitForEvent('download'), action(page, 'Save .mpd')]);
  expect(mpd.suggestedFilename()).toBe('Test-house.mpd');
  const mpdText = readFileSync(await mpd.path(), 'utf8');
  expect(mpdText.startsWith('0 FILE Test-house.ldr\n')).toBe(true);
  expect(mpdText.endsWith('0 NOFILE\n')).toBe(true);
});

test('a saved file opens again with the same parts', async ({ page }) => {
  await start(page);
  await addParts(page);
  const before = (await parts(page)).map((p) => ({ ...p, id: undefined }));
  const [download] = await Promise.all([page.waitForEvent('download'), action(page, 'Save .ldr')]);
  const text = readFileSync(await download.path(), 'utf8');
  await action(page, 'New');
  await answer(page, true);
  await expect.poll(() => drawn(page), LOAD).toBe(0);
  await upload(page, 'again.ldr', text);
  await expect.poll(() => drawn(page), LOAD).toBe(2);
  expect((await parts(page)).map((p) => ({ ...p, id: undefined }))).toEqual(before);
  await expect(page.locator('#file-report')).toBeHidden();
});

test('a file from another editor opens; what cannot be shown is reported', async ({ page }) => {
  await start(page);
  await upload(page, 'garage.ldr', OTHER);
  await expect.poll(() => drawn(page), LOAD).toBe(2);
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

// somebody else's models (#149): hand-written, the names in them are made up
const FOREIGN = [
  '0 Garage',
  '0 Name: garage.ldr',
  '0 Author: Ann Builder',
  '0 !LICENSE Licensed under CC BY 4.0 : see CAreadme.txt',
  '0 !HISTORY 2024-05-01 {Ann Builder} First version',
  '',
  '1 15 0 -24 0 1 0 0 0 1 0 0 0 1 3001.dat',
  '1 1 0 -8 40 1 0 0 0 1 0 0 0 1 3023.dat',
  '',
].join('\r\n');
const EMBEDDED = [
  '0 FILE custom.dat',
  '0 Custom tile (an embedded part, hand-written)',
  '0 Name: custom.dat',
  '0 Author: Cleo Part',
  '0 !LICENSE Licensed under CC BY 4.0 : see CAreadme.txt',
  '',
  '4 16 -10 0 -10 10 0 -10 10 0 10 -10 0 10',
  '0 NOFILE',
];
const FOREIGN_MPD = [
  '0 FILE car.ldr',
  '0 Car',
  '0 Name: car.ldr',
  '0 Author: Ann Builder',
  '0 !LICENSE Licensed under CC BY 2.0 and CC BY 4.0 : see CAreadme.txt',
  '',
  '1 4 0 -24 0 1 0 0 0 1 0 0 0 1 3001.dat',
  '1 16 0 -32 0 1 0 0 0 1 0 0 0 1 custom.dat',
  '0 NOFILE',
  ...EMBEDDED,
  '',
].join('\n');
const save = async (page, name) => {
  const [download] = await Promise.all([page.waitForEvent('download'), action(page, name)]);
  return readFileSync(await download.path(), 'utf8');
};
const today = (page) => page.evaluate(() => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
});
const menu = (page) => page.locator('summary[aria-label="Menu"]');
const addBrick = (page) => page.evaluate(() => { window.studbench.editor.model.add({ part: '3003.dat', colour: 4, position: { x: 80, y: -24, z: 0 } }); });

test('somebody else\'s model keeps its header and licence when saved; a change adds a dated note (#149)', async ({ page }) => {
  await start(page);
  await upload(page, 'garage.ldr', FOREIGN);
  await expect.poll(() => drawn(page), LOAD).toBe(2);
  await expect(page.locator('#file-report')).toBeHidden();
  // the model's info: whose it is and under which licence; the author field stays the user's own
  await menu(page).click();
  const origin = page.locator('#model-origin');
  await expect(origin).toHaveText(/Author: Ann Builder\. Licence: Licensed under CC BY 4\.0 : see CAreadme\.txt\. Saving keeps/);
  await expect(page.locator('#author-name')).toHaveValue('');
  await page.locator('#author-name').fill('A. Tester');
  await page.locator('#author-name').press('Tab');
  await axe(page);
  await menu(page).click();

  // not changed: what was opened, byte for byte
  expect(await save(page, 'Save .ldr')).toBe(FOREIGN);
  expect(await page.evaluate(() => window.studbench.files.origin)).toEqual({ author: 'Ann Builder', licence: 'Licensed under CC BY 4.0 : see CAreadme.txt', changed: false, modified: false });

  // changed: every header line stays and one dated line says who changed it with what
  await addBrick(page);
  await expect.poll(() => drawn(page), LOAD).toBe(3);
  const note = `0 !HISTORY ${await today(page)} {A. Tester} Modified with Studbench`;
  const changed = await save(page, 'Save .ldr');
  expect(changed.split('\n').slice(0, 6)).toEqual([...FOREIGN.split('\r\n').slice(0, 5), note]);
  expect(changed).toContain('1 4 80 -24 0 1 0 0 0 1 0 0 0 1 3003.dat');
  expect(changed).not.toContain('Created with Studbench');
  await expect(status(page)).toHaveText('Saved Garage.ldr.');

  // after a reload it is still Ann's model, and saving it again adds nothing
  await expect.poll(() => page.evaluate(() => localStorage.getItem('studbench.current')?.includes('Modified with Studbench'))).toBe(true);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-library', 'server', LOAD);
  await expect.poll(() => drawn(page), LOAD).toBe(3);
  await expect(page.locator('#model-name')).toHaveValue('Garage');
  expect(await save(page, 'Save .ldr')).toBe(changed);
  expect(await page.evaluate(() => window.studbench.files.origin)).toMatchObject({ author: 'Ann Builder', changed: false, modified: true });
  await menu(page).click();
  await expect(origin).toContainText('Author: Ann Builder.');
  await menu(page).click();

  // the parts list and the instructions name the author and the licence, and that the model was modified
  await Promise.all([page.waitForEvent('download'), action(page, 'Export parts list for Studstash')]);
  await expect(status(page)).toContainText('Model by Ann Builder, licence: Licensed under CC BY 4.0 : see CAreadme.txt.');
  await action(page, 'Instructions');
  const [pdf] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save as PDF' }).click()]);
  const bytes = readFileSync(await pdf.path(), 'latin1');
  expect(bytes).toContain('by Ann Builder');
  expect(bytes).toContain('Model licence: Licensed under CC BY 4.0 : see CAreadme.txt. Modified with Studbench.');
  await page.locator('#steps-close').click();

  // a new model is the user's own again
  await action(page, 'New');
  await answer(page, true);
  await expect.poll(() => drawn(page), LOAD).toBe(0);
  await addBrick(page);
  await expect.poll(() => drawn(page), LOAD).toBe(1);
  await page.locator('#model-name').fill('Mine');
  expect((await save(page, 'Save .ldr')).split('\n').slice(0, 4)).toEqual(['0 Mine', '0 Name: Mine.ldr', '0 Author: A. Tester', '0 // Created with Studbench']);
  await menu(page).click();
  await expect(origin).toBeHidden();
  expect(await page.evaluate(() => window.studbench.files.origin)).toBeNull();
});

test('an .mpd of somebody else keeps its embedded files; an .ldr of it says what it cannot hold (#149)', async ({ page }) => {
  await start(page);
  await upload(page, 'car.mpd', FOREIGN_MPD);
  await expect.poll(() => drawn(page), LOAD).toBe(1);
  // kept in the browser as it was read, although it has no groups
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('studbench.current')).ldr)).toBe(FOREIGN_MPD);
  expect(await save(page, 'Save .mpd')).toBe(FOREIGN_MPD);

  await addBrick(page);
  await expect.poll(() => drawn(page), LOAD).toBe(2);
  const note = `0 !HISTORY ${await today(page)} {Studbench user} Modified with Studbench`;
  const lines = (await save(page, 'Save .mpd')).split('\n');
  expect(lines.slice(0, 6)).toEqual([...FOREIGN_MPD.split('\n').slice(0, 5), note]);
  const at = lines.indexOf('0 FILE custom.dat');
  expect(lines.slice(at, at + EMBEDDED.length)).toEqual(EMBEDDED);

  const ldr = await save(page, 'Save .ldr');
  expect(ldr.split('\n').slice(0, 5)).toEqual([...FOREIGN_MPD.split('\n').slice(1, 5), note]);
  expect(ldr).not.toContain('0 FILE');
  await expect(status(page)).toHaveText('Saved Car.ldr. An .ldr file holds one model: the files embedded in the original are not in it. Save as .mpd to keep them.');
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
  await expect.poll(() => drawn(page), LOAD).toBe(1);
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
  await expect(page.locator('html')).toHaveAttribute('data-library', 'server', LOAD);
  await expect.poll(() => drawn(page), LOAD).toBe(2);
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
  await expect.poll(() => drawn(page), LOAD).toBe(0);
  await page.locator('#model-open').click();
  await expect.poll(() => drawn(page), LOAD).toBe(2);
  await page.locator('#model-remove').click();
  await answer(page, false);
  await expect(page.locator('#model-list')).toHaveValue('Shelf');
  await page.locator('#model-remove').click();
  await answer(page, true);
  await expect(status(page)).toHaveText('Removed Shelf from this browser.');
  await expect(page.locator('#model-open')).toBeDisabled();
  await axe(page);
});

test('New asks before it throws parts away', async ({ page }) => {
  await start(page);
  await addParts(page);
  await action(page, 'New');
  await answer(page, false);
  expect(await parts(page)).toHaveLength(2);
  await action(page, 'New');
  await answer(page, true);
  await expect.poll(() => drawn(page), LOAD).toBe(0);
  await expect(status(page)).toHaveText('New model.');
  await action(page, 'New'); // empty: no question
});

test('without the parts library a file cannot be opened and says why', async ({ page }) => {
  await start(page, { library: false });
  await upload(page, 'a.ldr', '0 A\n1 4 0 0 0 1 0 0 0 1 0 0 0 1 3001.dat\n');
  await expect(status(page)).toContainText('Get the parts library first');
});
