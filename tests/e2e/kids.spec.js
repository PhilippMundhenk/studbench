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

const menu = (page) => page.locator('.menu summary');
const html = (page) => page.locator('html');
const add = (page, part, x = 0, z = 0) => page.evaluate(([p, px, pz]) => window.studbench.editor.model.add({ part: p, colour: 4, position: { x: px, y: -24, z: pz } }), [part, x, z]);
const size = (page) => page.evaluate(() => window.studbench.editor.model.size);
async function addProfile(page, name) {
  if (!(await page.locator('.menu').evaluate((m) => m.open))) await menu(page).click();
  await page.getByLabel('Name of a new profile').fill(name);
  await page.getByRole('button', { name: 'Add profile' }).click();
}

test('a profile for a child turns on kids mode: starter palette, big buttons, no search', async ({ page }) => {
  await start(page);
  await expect(page.locator('#profile-badge')).toHaveAttribute('aria-label', 'Profile: Family. Switch profile');
  await addProfile(page, 'Mia');
  await expect(html(page)).toHaveAttribute('data-kids', 'true');
  await expect(page.locator('#profile-badge')).toHaveAttribute('aria-label', 'Profile: Mia, kids mode. Switch profile');
  expect(await page.locator('#profile-badge .profile-name').evaluate((e) => e.getBoundingClientRect().width)).toBeLessThanOrEqual(1); // kids mode: the picture only
  await expect(page.locator('#profile-status')).toContainText('Added the profile Mia');
  await menu(page).click();
  await expect(page.locator('.part-tile')).toHaveCount(8);
  await expect(page.locator('.part-tile[data-part="3034.dat"]')).toHaveCount(0);
  await expect(page.locator('#colour-select option')).toHaveCount(6);
  await expect(page.getByLabel('Search')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Used vs. owned' })).toBeHidden();
  for (const name of ['Add part', 'Turn', 'Undo']) {
    const box = await page.getByRole('button', { name, exact: true }).boundingBox();
    expect(box.height).toBeGreaterThanOrEqual(56);
  }
  await expect(page.locator('#part-count')).toHaveText('8 parts');
  for (const theme of ['light', 'dark']) {
    await menu(page).click();
    await page.locator('#theme').selectOption(theme);
    await menu(page).click();
    await axe(page);
  }
});

test('profiles keep their own models; removing a profile asks first and deletes its models', async ({ page }) => {
  await start(page);
  await add(page, '3001.dat');
  await addProfile(page, 'Mia');
  await expect.poll(() => size(page)).toBe(0); // the child's own, empty model
  await add(page, '3003.dat', 100, 100);
  await add(page, '3003.dat', 200, 100);
  await page.locator('#profile-select').selectOption({ label: 'Family' });
  await expect(html(page)).toHaveAttribute('data-kids', 'false');
  await expect.poll(() => size(page)).toBe(1);
  await expect(page.locator('.part-tile')).toHaveCount(27);
  await page.locator('#profile-select').selectOption({ label: 'Mia' });
  await expect.poll(() => size(page)).toBe(2);
  await expect(page.locator('html')).toHaveAttribute('data-autosave', 'saved');
  await page.reload();
  await expect(html(page)).toHaveAttribute('data-kids', 'true');
  await expect.poll(() => size(page)).toBe(2);
  await page.locator('.menu summary').click();
  page.once('dialog', (dialog) => dialog.dismiss());
  await page.getByRole('button', { name: 'Remove profile' }).click();
  await expect(page.locator('#profile-select')).toHaveValue('p1');
  page.once('dialog', (dialog) => { expect(dialog.message()).toContain('Remove the profile Mia'); dialog.accept(); });
  await page.getByRole('button', { name: 'Remove profile' }).click();
  await expect(page.locator('#profile-status')).toHaveText('Removed the profile Mia.');
  await expect(page.locator('#profile-select option')).toHaveCount(1);
  await expect(html(page)).toHaveAttribute('data-kids', 'false');
  await expect.poll(() => size(page)).toBe(1);
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('studbench.profile.')))).toEqual([]);
  await expect(page.getByRole('button', { name: 'Remove profile' })).toBeDisabled();
});

test('profile names are checked and a damaged profile list is ignored', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('studbench.profiles', '{oops'));
  await start(page);
  await addProfile(page, '  ');
  await expect(page.locator('#profile-status')).toHaveText('Type a name for the profile first.');
  await addProfile(page, 'Mia');
  await addProfile(page, 'mia');
  await expect(page.locator('#profile-status')).toHaveText('There is a profile called mia already.');
});

test('kids mode snaps a part to the nearest place that fits, and asks before deleting', async ({ page }) => {
  await start(page);
  await menu(page).click();
  await page.getByLabel('Kids mode').check();
  await expect(page.locator('#profile-status')).toHaveText('Kids mode is on.');
  await menu(page).click();
  await add(page, '3001.dat');
  await page.locator('.part-tile[data-part="3001.dat"]').click();
  await expect.poll(() => page.evaluate(() => window.studbench.editor.state.ghost !== null)).toBe(true);
  // half on the first brick: a grown-up's editor shows red here, kids mode finds a place beside it
  const p = await page.evaluate(() => window.studbench.editor.screenPoint({ x: 0, y: 0, z: -25 }));
  await page.mouse.move(p.x, p.y, { steps: 2 });
  await expect(page.locator('#ghost-status')).toHaveText('fits here');
  await page.mouse.down();
  await page.mouse.up();
  await expect.poll(() => size(page)).toBe(2);
  const [a, b] = await page.evaluate(() => window.studbench.editor.model.parts.map((q) => q.position));
  expect(Math.hypot(a.x - b.x, a.z - b.z) + Math.abs(a.y - b.y)).toBeGreaterThanOrEqual(24);
  // delete: the question can be answered with no
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.studbench.editor.select(2));
  page.once('dialog', (dialog) => { expect(dialog.message()).toContain('Delete Brick 2 x 4, Red?'); dialog.dismiss(); });
  await page.getByRole('button', { name: 'Delete' }).click();
  expect(await size(page)).toBe(2);
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Delete' }).click();
  await expect.poll(() => size(page)).toBe(1);
  // and kids mode can be turned off again
  await menu(page).click();
  await page.getByLabel('Kids mode').uncheck();
  await expect(html(page)).toHaveAttribute('data-kids', 'false');
  await expect(page.locator('.part-tile')).toHaveCount(27);
});

test('in kids mode a file does not replace the model without asking', async ({ page }) => {
  await start(page);
  await add(page, '3001.dat');
  await menu(page).click();
  await page.getByLabel('Kids mode').check();
  await menu(page).click();
  const file = '0 Other\n1 4 0 -24 0 1 0 0 0 1 0 0 0 1 3003.dat\n';
  page.once('dialog', (dialog) => dialog.dismiss());
  await page.evaluate((text) => window.studbench.files.openText(text, 'other'), file);
  expect(await page.evaluate(() => window.studbench.editor.model.parts.map((q) => q.part))).toEqual(['3001.dat']);
  page.once('dialog', (dialog) => dialog.accept());
  await page.evaluate((text) => window.studbench.files.openText(text, 'other'), file);
  await expect.poll(() => page.evaluate(() => window.studbench.editor.model.parts.map((q) => q.part))).toEqual(['3003.dat']);
});
