// "Build it yourself" (#146): a model with steps is built by the child, step by step, with ghosts where the
// parts go and pictures of the parts; a wrong part goes away again; the model comes back afterwards. The
// model is a hand-written stand-in for an official set's model (parts of the demo library).
import { test, expect, axe, LOAD, drawn } from './fixtures.js';
import { start, noWords, guard } from './guard.js';

const TOWER = [
  '0 Little Tower',
  '0 Name: tower.ldr',
  '0 Author: Ann Builder',
  '0 !LICENSE Licensed under CC BY 4.0 : see CAreadme.txt',
  '0 !STUDBENCH FIXTURE hand-written test model, not an LDraw.org file',
  '',
  '1 4 -40 -24 0 1 0 0 0 1 0 0 0 1 3001.dat',
  '1 4 40 -24 0 1 0 0 0 1 0 0 0 1 3001.dat',
  '0 STEP',
  '1 14 -20 -48 0 0 0 1 0 1 0 -1 0 0 3003.dat',
  '0 STEP',
  '1 15 0 -56 0 1 0 0 0 1 0 0 0 1 3020.dat',
  '0 STEP',
  '',
].join('\n');

const panel = (page) => page.locator('#build-panel');
const size = (page) => page.evaluate(() => window.studbench.editor.model.size);
const ghosts = (page) => page.evaluate(() => window.studbench.build.ghosts);
const put = (page, part, colour, x, y, z, rotation = 0) => page.evaluate((p) => window.studbench.editor.model.add(p), { part, colour, position: { x, y, z }, rotation });
const items = (page) => page.locator('#build-parts .build-item').evaluateAll((els) => els.map((e) => [e.dataset.part, e.dataset.colour, e.textContent]));

async function openTower(page) {
  await page.evaluate((text) => window.studbench.files.openText(text, 'tower', { asked: true }), TOWER);
  await expect.poll(() => drawn(page), LOAD).toBe(4);
  await expect(page.locator('#build-open')).toBeVisible();
}

test('a child builds a model with steps: ghosts and pictures show what goes where, wrong parts go away (#146)', async ({ page }) => {
  await start(page, { kids: true });
  await openTower(page);
  const before = await page.evaluate(() => window.studbench.editor.model.parts.map(({ id, ...p }) => p)); // eslint-disable-line no-unused-vars
  await page.locator('#build-open').click();
  await expect(panel(page)).toBeVisible();
  await expect.poll(() => size(page)).toBe(0);
  await expect.poll(() => ghosts(page), LOAD).toBe(2);
  await expect(page.locator('#build-open')).toBeHidden();
  await expect(page.locator('#build-progress')).toHaveAttribute('aria-label', 'Step 1 of 3');
  expect(await items(page)).toEqual([['3001.dat', '4', '×2']]);
  await expect(page.locator('#build-parts .build-item')).toHaveAttribute('aria-label', '2 × Brick 2 x 4, Red');
  await noWords(page, 'build it yourself');
  await guard(page, 'build it yourself');
  await axe(page);

  // a tap on the picture takes the part in its colour
  await page.locator('#build-parts .build-item').click();
  await expect.poll(() => page.evaluate(() => { const s = window.studbench.editor.state; return [s.mode, s.spec?.part, s.spec?.colour, s.rotation]; })).toEqual(['placing', '3001.dat', 4, 0]);

  // a part in the wrong place goes away again, with the ✗
  await put(page, '3001.dat', 4, 200, -24, 0);
  await expect.poll(() => size(page)).toBe(0);
  await expect(page.locator('#build-status')).toHaveAttribute('data-state', 'error');
  await expect(page.locator('#build-status')).toHaveText('That part does not go there: put it where its see-through copy is.');
  await expect(page.locator('#build-status')).toBeVisible(); // the ✗ sign in kids mode

  // the right parts stay; the step is done and the next one shows
  await put(page, '3001.dat', 4, -40, -24, 0);
  await expect.poll(() => ghosts(page)).toBe(1);
  await put(page, '3001.dat', 4, 40, -24, 0);
  await expect(page.locator('#build-progress')).toHaveAttribute('aria-label', 'Step 2 of 3');
  expect(await items(page)).toEqual([['3003.dat', '14', '×1']]);
  // taken from the picture, it is turned the way it goes
  await page.locator('#build-parts .build-item').click();
  await expect.poll(() => page.evaluate(() => [window.studbench.editor.state.spec?.part, window.studbench.editor.state.rotation])).toEqual(['3003.dat', 1]);
  await put(page, '3003.dat', 14, -20, -48, 0, 0); // turned the wrong way
  await expect.poll(() => size(page)).toBe(2);
  await put(page, '3003.dat', 14, -20, -48, 0, 1);
  await expect(page.locator('#build-progress')).toHaveAttribute('aria-label', 'Step 3 of 3');
  await put(page, '3020.dat', 15, 0, -56, 0);
  // all built: the big ✓
  await expect(page.locator('#build-done')).toBeVisible();
  await expect(page.locator('#build-progress')).toHaveAttribute('aria-label', 'All steps built');
  await expect(page.locator('#build-status')).toHaveText('Finished: you built Little Tower!');
  await expect.poll(() => ghosts(page)).toBe(0);
  await noWords(page, 'built');

  // closing brings the model back as it was, still Ann's and unchanged
  await page.locator('#build-close').click();
  await expect(panel(page)).toBeHidden();
  await expect.poll(() => drawn(page), LOAD).toBe(4);
  expect(await page.evaluate(() => window.studbench.editor.model.parts.map(({ id, ...p }) => p))).toEqual(before); // eslint-disable-line no-unused-vars
  expect(await page.evaluate(() => window.studbench.files.origin)).toMatchObject({ author: 'Ann Builder', changed: false });
  await expect(page.locator('html')).toHaveAttribute('data-autosave', 'saved', LOAD);
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => /current/.test(k)).map((k) => localStorage.getItem(k)).join('\n'))).toContain('Little Tower');
  await expect(page.locator('#build-open')).toBeVisible();
  await expect(page.locator('#build-open')).toBeFocused();
});

test('the model is kept while building, and New ends the building (#146)', async ({ page }) => {
  await start(page);
  await openTower(page);
  await expect(page.locator('html')).toHaveAttribute('data-autosave', 'saved', LOAD);
  // the instructions close when the building starts
  await page.evaluate(() => document.getElementById('steps-open').click());
  await expect(page.locator('#steps-panel')).toBeVisible();
  await page.locator('#build-open').click();
  await expect(panel(page)).toBeVisible();
  await expect(page.locator('#steps-panel')).toBeHidden();
  await expect(page.locator('.build-hint')).toBeVisible(); // grown-ups get the words
  // starting again while building does nothing
  await page.evaluate(() => window.studbench.build.start());
  expect(await size(page)).toBe(0);
  await put(page, '3001.dat', 4, -40, -24, 0);
  await expect.poll(() => ghosts(page), LOAD).toBe(1);
  // the autosave keeps the whole model while the child builds
  expect(await page.evaluate(() => window.studbench.files.held)).toBe(true);
  await page.reload();
  await expect.poll(() => drawn(page), LOAD).toBe(4);
  await expect(panel(page)).toBeHidden();
  await page.locator('#build-open').click();
  await expect(panel(page)).toBeVisible();
  // a new model ends the building; nothing comes back
  await page.evaluate(() => document.getElementById('file-new').click());
  await expect(panel(page)).toBeHidden();
  expect(await size(page)).toBe(0);
  expect(await page.evaluate(() => [window.studbench.build.active, window.studbench.files.held])).toEqual([false, false]);
  await expect(page.locator('#build-open')).toBeHidden();
  // nothing to build in an empty model; stopping when not building does nothing
  await page.evaluate(async () => { await window.studbench.build.start(); await window.studbench.build.stop(); });
  expect(await page.evaluate(() => window.studbench.build.active)).toBe(false);
  await expect(panel(page)).toBeHidden();
});
