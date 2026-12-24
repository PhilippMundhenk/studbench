import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, ready, axe, answer, LOAD } from './fixtures.js';
import { FIXTURE_LIBRARY } from '../helpers/zip.js';
import { noWords } from './guard.js';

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
  await expect(page.locator('html')).toHaveAttribute('data-library', 'server', LOAD);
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
  await expect(page.locator('#profile-badge')).toHaveAttribute('aria-label', 'Profile: Mia (child). Switch profile');
  expect(await page.locator('#profile-badge .profile-name').evaluate((e) => e.getBoundingClientRect().width)).toBeLessThanOrEqual(1); // kids mode: the picture only
  await expect(page.locator('#profile-status')).toContainText('Added the profile Mia');
  await menu(page).click();
  // the picture groups first (#98); Favourites hold the starter set
  await expect(page.locator('.group-tile[data-group="favourites"]')).toBeVisible();
  await expect(page.locator('.part-tile')).toHaveCount(0);
  await page.locator('.group-tile[data-group="favourites"]').click();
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
  await page.getByRole('button', { name: 'Remove profile' }).click();
  await answer(page, false);
  await expect(page.locator('#profile-select')).toHaveValue('p1');
  await page.getByRole('button', { name: 'Remove profile' }).click();
  await answer(page, true, 'Remove the profile Mia');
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
  await page.locator('.group-tile[data-group="favourites"]').click();
  await page.locator('.part-tile[data-part="3001.dat"]').click();
  await expect.poll(() => page.evaluate(() => window.studbench.editor.state.ghost !== null), LOAD).toBe(true);
  // half on the first brick: a grown-up's editor shows red here, kids mode finds a place beside it
  const p = await page.evaluate(() => window.studbench.editor.screenPoint({ x: 0, y: 0, z: -25 }));
  await page.mouse.move(p.x, p.y, { steps: 2 });
  await expect(page.locator('#ghost-status')).toHaveText('fits here');
  await page.mouse.down();
  await page.mouse.up();
  await expect.poll(() => size(page)).toBe(2);
  const [a, b] = await page.evaluate(() => window.studbench.editor.model.parts.map((q) => q.position));
  expect(Math.hypot(a.x - b.x, a.z - b.z) + Math.abs(a.y - b.y)).toBeGreaterThanOrEqual(24);
  // delete: no question (#109), the part puffs away and Undo pulses; Undo brings it back
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.studbench.editor.select(2));
  await page.getByRole('button', { name: 'Delete' }).click();
  await expect.poll(() => size(page)).toBe(1);
  await expect(page.locator('#ask')).toBeHidden();
  await expect(page.locator('#undo')).toHaveClass(/pulse/);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => size(page)).toBe(2);
  await page.evaluate(() => window.studbench.editor.select(2));
  await page.keyboard.press('Delete');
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
  const asked = page.evaluate((text) => window.studbench.files.openText(text, 'other'), file);
  await answer(page, false);
  await asked;
  expect(await page.evaluate(() => window.studbench.editor.model.parts.map((q) => q.part))).toEqual(['3001.dat']);
  const opened = page.evaluate((text) => window.studbench.files.openText(text, 'other'), file);
  await answer(page, true);
  await opened;
  // kids mode: a picture and big ✓ / ✗, no sentences (#109)
  await page.evaluate(() => { window.studbench.files.openText('0 Again\n1 4 0 -24 0 1 0 0 0 1 0 0 0 1 3001.dat\n', 'again'); });
  await expect(page.locator('#ask .ask-picture:visible, #ask .ask-icon:visible')).toHaveCount(1); // a picture of the model, or a big icon
  for (const id of ['#ask-ok', '#ask-cancel']) {
    const box = await page.locator(id).boundingBox();
    expect(box.height).toBeGreaterThanOrEqual(56);
    expect(await page.locator(`${id} .label`).evaluate((e) => e.getBoundingClientRect().width)).toBeLessThanOrEqual(1);
  }
  expect(await page.locator('#ask-text').evaluate((e) => e.getBoundingClientRect().width)).toBeLessThanOrEqual(1);
  await axe(page);
  await page.keyboard.press('Escape'); // Escape answers no
  await expect(page.locator('#ask')).toBeHidden();
  await expect.poll(() => page.evaluate(() => window.studbench.editor.model.parts.map((q) => q.part))).toEqual(['3003.dat']);
});

test('kids mode shows signs instead of sentences: ✓ while the part fits, a shaking ✗ where it cannot go, a pop when placed (#138)', async ({ page }) => {
  await start(page);
  await menu(page).click();
  await page.getByLabel('Kids mode').check();
  await menu(page).click();
  // the grown-ups' tools are not in the kids' bars; keys still work for grown-ups helping
  for (const id of ['mirror-part', 'copy-part', 'paste-part', 'group-part', 'ungroup-part', 'save-ldr', 'steps-open', 'baseplate-open', 'stability-open', 'turntable-open', 'toolbar-hide']) {
    await expect(page.locator(`#${id}`), id).toBeHidden();
  }
  await page.locator('.group-tile[data-group="favourites"]').click();
  await page.locator('.part-tile[data-part="3001.dat"]').click();
  await expect.poll(() => page.evaluate(() => window.studbench.editor.state.ghost !== null)).toBe(true);
  const fits = await page.evaluate(() => window.studbench.editor.screenPoint({ x: 0, y: 0, z: 0 }));
  await page.mouse.move(fits.x, fits.y, { steps: 2 });
  // the words stay for screen readers; on screen a green ✓ at the ghost (#151)
  const ghost = page.locator('#ghost-status');
  const sign = page.locator('.ghost-badge');
  await expect(ghost).toHaveText('fits here');
  await expect(ghost).toHaveAttribute('data-state', 'ok');
  expect((await ghost.boundingBox()).width).toBeLessThanOrEqual(1);
  await expect(sign).toBeVisible();
  await expect(sign).toHaveAttribute('data-state', 'ok');
  await noWords(page, 'placing');
  // the pop lives 0.45 s: count it when it is added, so a slow runner cannot miss it between two polls
  await page.evaluate(() => {
    window.pops = 0;
    new MutationObserver((changes) => {
      for (const c of changes) for (const n of c.addedNodes) if (n.classList?.contains('pop')) window.pops += 1;
    }).observe(document.body, { childList: true, subtree: true });
  });
  await page.mouse.down();
  await page.mouse.up();
  await expect.poll(() => size(page)).toBe(1);
  await expect.poll(() => page.evaluate(() => window.pops)).toBe(1); // a small pop where the part landed
  await expect(page.locator('.pop')).toHaveCount(0);
  await expect(page.locator('#edit-status')).toContainText('Placed');
  expect((await page.locator('#edit-status').boundingBox()).width).toBeLessThanOrEqual(1); // for screen readers only
  // off the baseplate: the ghost waits at the plate's edge, red, and its ✗ shakes, also when the child taps there
  const view = await page.locator('#scene').boundingBox();
  await page.mouse.move(view.x + view.width / 2, view.y + 12, { steps: 2 });
  await expect(ghost).toHaveAttribute('data-state', 'error');
  await expect(sign).toHaveAttribute('data-state', 'error');
  await expect(sign).toHaveClass(/shake/);
  const edge = await page.evaluate(() => window.studbench.editor.state.result.position);
  expect(Math.max(Math.abs(edge.x), Math.abs(edge.z))).toBeLessThanOrEqual(330); // not hanging far away
  await page.evaluate(() => document.querySelector('.ghost-badge').classList.remove('shake'));
  await page.mouse.down();
  await page.mouse.up();
  const status = page.locator('#edit-status');
  await expect(status).toHaveAttribute('data-state', 'error');
  await expect(status).toContainText('cannot go here');
  await expect(sign).toHaveClass(/shake/);
  expect((await status.boundingBox()).width).toBeLessThanOrEqual(1); // one sign, not a second one in the corner
  await expect(page.locator('.ghost-badge')).toHaveCount(1);
  expect(await size(page)).toBe(1);
  await noWords(page, 'cannot go here');
  for (const theme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: theme });
    await axe(page);
  }
  // grown-ups keep the words
  await page.keyboard.press('Escape');
  await menu(page).click();
  await page.getByLabel('Kids mode').uncheck();
  await menu(page).click();
  await expect(page.locator('#mirror-part')).toBeVisible();
  await expect(sign).toBeHidden();
  await page.evaluate(() => { const s = document.getElementById('edit-status'); s.classList.remove('shake'); s.dataset.state = 'error'; s.textContent = 'Something went wrong.'; });
  await expect(status).not.toHaveClass(/shake/);
  expect((await status.boundingBox()).width).toBeGreaterThan(56);
});
