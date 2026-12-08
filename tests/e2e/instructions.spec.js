// Building instructions: steps from the build order, the step view, editing steps, 0 STEP in files, PDF (#44).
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

const run = (page, fn, arg) => page.evaluate(fn, arg);
const stepNumbers = (page) => run(page, () => window.studbench.editor.model.parts.map((p) => p.step ?? 0));
const visible = (page) => run(page, () => [...window.studbench.editor.objects.values()].filter((o) => o.visible).length);

async function build(page) {
  await run(page, () => {
    const { model } = window.studbench.editor;
    model.add({ part: '3001.dat', colour: 4, position: { x: 0, y: -24, z: 0 } });
    model.add({ part: '3003.dat', colour: 14, position: { x: 80, y: -24, z: 0 } });
    model.add({ part: '3001.dat', colour: 4, position: { x: 0, y: -48, z: 0 } });
    model.add({ part: '3023.dat', colour: 1, position: { x: 0, y: -56, z: 0 } });
  });
  await expect.poll(() => run(page, () => window.studbench.editor.objects.size)).toBe(4);
}

test('steps come from the build order, are shown one by one, can be changed and undone', async ({ page }) => {
  await start(page);
  await build(page);
  await page.getByRole('button', { name: 'Instructions' }).click();
  const panel = page.locator('#steps-panel');
  const label = page.locator('#step-label');
  const status = page.locator('#steps-status');
  await expect(panel).toBeVisible();
  await expect(label).toHaveText('Step 1 of 3');
  await expect(status).toHaveText('Made 3 steps from the build order. They are saved with the model.');
  await expect(page.locator('#step-parts li')).toHaveText(['1 × Brick 2 x 4, Red', '1 × Brick 2 x 2, Yellow']);
  expect(await stepNumbers(page)).toEqual([1, 1, 2, 3]);
  expect(await visible(page)).toBe(2);
  expect(await run(page, () => window.studbench.instructions.marks)).toBe(1);
  await expect(page.locator('#step-prev')).toBeDisabled();
  await axe(page);

  await page.getByRole('button', { name: 'Next step', exact: true }).click();
  await expect(label).toHaveText('Step 2 of 3');
  expect(await visible(page)).toBe(3);

  await page.getByRole('button', { name: 'Merge with the next step' }).click();
  await expect(label).toHaveText('Step 2 of 2');
  expect(await stepNumbers(page)).toEqual([1, 1, 2, 2]);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(label).toHaveText('Step 2 of 3');
  expect(await stepNumbers(page)).toEqual([1, 1, 2, 3]);

  await page.getByRole('button', { name: 'Move step earlier' }).click();
  await expect(label).toHaveText('Step 1 of 3');
  expect(await stepNumbers(page)).toEqual([2, 2, 1, 3]);
  await page.getByRole('button', { name: 'Move step later' }).click();
  await expect(label).toHaveText('Step 2 of 3');
  expect(await stepNumbers(page)).toEqual([1, 1, 2, 3]);

  // split off a selected part of the first step
  await page.getByRole('button', { name: 'Previous step', exact: true }).click();
  await expect(page.locator('#step-split')).toBeDisabled();
  await run(page, () => { window.studbench.editor.select(2); window.studbench.instructions.render(); });
  await page.getByRole('button', { name: 'Split off the selected parts' }).click();
  await expect(label).toHaveText('Step 2 of 4');
  await expect(status).toHaveText('The selected parts are step 2 now.');
  expect(await stepNumbers(page)).toEqual([1, 2, 3, 4]);

  await page.getByRole('button', { name: 'Automatic steps' }).click();
  await expect(label).toHaveText('Step 1 of 3');
  expect(await stepNumbers(page)).toEqual([1, 1, 2, 3]);

  // a new part shows the step it is in
  await run(page, () => window.studbench.editor.model.add({ part: '3020.dat', colour: 2, position: { x: 80, y: -32, z: 0 } }));
  await expect(label).toHaveText('Step 4 of 4');
  expect(await visible(page)).toBe(5);

  await page.locator('#steps-close').click();
  await expect(panel).toBeHidden();
  await expect(page.getByRole('button', { name: 'Instructions' })).toBeFocused();
  expect(await visible(page)).toBe(5);
  expect(await run(page, () => window.studbench.instructions.marks)).toBe(0);

  await run(page, () => window.studbench.editor.model.clear());
  await page.getByRole('button', { name: 'Instructions' }).click();
  await expect(label).toHaveText('The model has no parts yet.');
  await expect(page.locator('#steps-pdf')).toBeDisabled();
});

test('steps are saved as 0 STEP and read back; the PDF has a page per step', async ({ page }) => {
  await start(page);
  await build(page);
  await page.locator('#model-name').fill('Tower');
  await page.getByRole('button', { name: 'Instructions' }).click();
  await expect(page.locator('#step-label')).toHaveText('Step 1 of 3');

  const [ldr] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save .ldr' }).click()]);
  const text = readFileSync(await ldr.path(), 'utf8');
  expect(text.split('\n').filter((l) => l === '0 STEP')).toHaveLength(2);
  await page.locator('#steps-close').click();

  await run(page, async (ldrText) => {
    window.studbench.editor.model.clear();
    await window.studbench.files.openText(ldrText, 'Tower');
  }, text);
  await expect.poll(() => run(page, () => window.studbench.editor.objects.size)).toBe(4);
  expect(await stepNumbers(page)).toEqual([1, 1, 2, 3]);

  await page.getByRole('button', { name: 'Instructions' }).click();
  await expect(page.locator('#steps-status')).toHaveText('');
  const [pdf] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save as PDF' }).click()]);
  expect(pdf.suggestedFilename()).toBe('Tower.pdf');
  const bytes = readFileSync(await pdf.path(), 'latin1');
  expect(bytes.startsWith('%PDF-')).toBe(true);
  expect(bytes).toContain('Step 3 of 3');
  expect(bytes).toContain('Parts list');
  await expect(page.locator('#steps-status')).toHaveText('Saved Tower.pdf: 3 steps on 5 pages.');
  // the view is back on the step shown before
  await expect(page.locator('#step-label')).toHaveText('Step 1 of 3');
  expect(await visible(page)).toBe(2);
  await axe(page);
});
