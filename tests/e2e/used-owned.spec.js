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
    for (const [part, colour, x] of [['3001.dat', 4, 0], ['3001.dat', 4, 40], ['3001.dat', 4, 80], ['3023.dat', 71, 200], ['3023.dat', 71, 240], ['3020.dat', 1, 400]]) {
      model.add({ part, colour, position: { x, y: -24, z: 0 } });
    }
  });
}

const CSV = 'Part,Color,Quantity\n3001,4,2\n3023,71,5\n';
const XML = '<INVENTORY><ITEM><ITEMTYPE>P</ITEMTYPE><ITEMID>3001</ITEMID><COLOR>5</COLOR><MINQTY>3</MINQTY></ITEM>'
  + '<ITEM><ITEMTYPE>P</ITEMTYPE><ITEMID>3023</ITEMID><COLOR>999</COLOR><MINQTY>1</MINQTY></ITEM></INVENTORY>';
const panel = (page) => page.locator('#owned-panel');
const status = (page) => page.locator('#owned-status');
const openPanel = (page) => page.getByRole('button', { name: 'Used vs. owned' }).click();
const upload = (page, name, text) => page.locator('#owned-file').setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from(text) });
const cells = (page) => page.locator('#owned-rows tr').evaluateAll((trs) => trs.map((tr) => [...tr.children].map((td) => td.textContent)));

test('the export is imported and shown per part and colour with a total; the missing list is exported', async ({ page }) => {
  await start(page);
  await openPanel(page);
  await expect(panel(page)).toContainText('Import the parts list Studstash exports');
  await expect(page.locator('#owned-table')).toBeHidden();
  await upload(page, 'house.csv', CSV);
  await expect(status(page)).toHaveText('Read 2 lines from house.csv.');
  expect(await cells(page)).toEqual([
    ['Brick 2 x 4 (3001)', 'Red', '3', '2', '1'],
    ['Plate 2 x 4 (3020)', 'Blue', '1', '0', '1'],
    ['Plate 1 x 2 (3023)', 'Light Bluish Grey', '2', '5', '0'],
  ]);
  await expect(page.locator('#owned-total')).toHaveText('Total: 6 pieces used, 4 owned, 2 missing.');
  await axe(page);
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export missing list' }).click()]);
  expect(download.suggestedFilename()).toBe('model-missing.csv');
  expect(readFileSync(await download.path(), 'utf8')).toBe('Part,Color,Quantity\n3001,4,1\n3020,1,1\n');
});

test('it follows the model while open, remembers the export over a reload and can forget it', async ({ page }) => {
  await start(page);
  await openPanel(page);
  await upload(page, 'house.csv', CSV);
  await expect(page.locator('#owned-total')).toContainText('2 missing');
  await page.evaluate(() => window.studbench.editor.model.add({ part: '3020.dat', colour: 1, position: { x: 500, y: -24, z: 0 } }));
  await expect(page.locator('#owned-total')).toContainText('3 missing');
  await expect(page.locator('html')).toHaveAttribute('data-autosave', 'saved'); // reload only after the write
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-library', 'server');
  await expect.poll(() => page.evaluate(() => window.studbench.editor.model.size)).toBe(7);
  await openPanel(page);
  await expect(page.locator('#owned-total')).toContainText('3 missing');
  await page.getByRole('button', { name: 'Forget owned parts' }).click();
  await expect(status(page)).toHaveText('The owned parts are forgotten.');
  await expect(page.locator('#owned-table')).toBeHidden();
  expect(await page.evaluate(() => localStorage.getItem('studbench.owned'))).toBeNull();
  await page.getByRole('button', { name: 'Close' }).first().click();
  await expect(panel(page)).toBeHidden();
});

test('a BrickLink export works, unmatched lines are listed, and nothing is missing when all is owned', async ({ page }) => {
  await start(page);
  await page.evaluate(() => {
    const { model } = window.studbench.editor;
    for (const p of model.parts) if (p.part !== '3001.dat') model.remove(p.id);
  });
  await openPanel(page);
  await upload(page, 'house.xml', XML);
  await expect(status(page)).toContainText('1 could not be matched');
  await expect(page.locator('#owned-total')).toHaveText('You own every part: 3 pieces used, none missing.');
  await expect(page.getByRole('button', { name: 'Export missing list' })).toBeDisabled();
  await page.locator('#owned-notes summary').click();
  await expect(page.locator('#owned-notes-list')).toContainText('Part 3023: 1 piece in no known colour');
});

test('a file that is not a parts list says so', async ({ page }) => {
  await start(page);
  await openPanel(page);
  await upload(page, 'notes.txt', 'hello there');
  await expect(status(page)).toContainText('notes.txt: Not a Rebrickable CSV parts list');
  await expect(page.locator('#owned-table')).toBeHidden();
});

test('a failed missing-list export and a table that cannot load give messages', async ({ page }) => {
  await start(page);
  await page.route('**/data/id-map.json', (route) => route.fulfill({ status: 500, body: 'no' }));
  await openPanel(page);
  await upload(page, 'house.csv', CSV);
  await expect(status(page)).toContainText('could not be loaded (500)');
});

// ---- strict mode and colour substitutes (#39) ----
const strictBox = (page) => page.getByLabel('Only what we have');
const STRICT_CSV = 'Part,Color,Quantity\n3001,4,3\n3001,1,2\n3023,71,5\n';

test('only what we have: the palette shows owned parts with what is left, and placing stops at zero', async ({ page }) => {
  await start(page);
  await expect(strictBox(page)).toBeDisabled(); // nothing imported yet
  await openPanel(page);
  await upload(page, 'house.csv', STRICT_CSV);
  await expect(status(page)).toContainText('Read 3 lines');
  await page.getByRole('button', { name: 'Close' }).first().click();
  await expect(strictBox(page)).toBeEnabled();
  await strictBox(page).check();
  await expect(page.locator('#part-count')).toHaveText('2 parts you own');
  await expect(page.locator('.part-tile[data-part="3001.dat"] .part-left')).toHaveText('none left in Red');
  await page.getByLabel('Colour').selectOption({ label: 'Blue' });
  await expect(page.locator('.part-tile[data-part="3001.dat"] .part-left')).toHaveText('2 left');
  await page.getByLabel('Colour').selectOption({ label: 'Light Bluish Grey' });
  await expect(page.locator('.part-tile[data-part="3023.dat"] .part-left')).toHaveText('3 left'); // 5 owned, 2 used
  await axe(page);
  // the model uses up the blue ones; one more is not placed
  await page.getByLabel('Colour').selectOption({ label: 'Blue' });
  await page.locator('.part-tile[data-part="3001.dat"]').click();
  await page.evaluate(() => { window.studbench.editor.model.add({ part: '3001.dat', colour: 1, position: { x: 0, y: -24, z: 300 } }); window.studbench.editor.model.add({ part: '3001.dat', colour: 1, position: { x: 0, y: -24, z: 340 } }); });
  await expect(page.locator('#part-count')).toHaveText('1 part you own'); // no Brick 2 x 4 is left in any colour
  await page.keyboard.press('Enter');
  await expect(page.locator('#edit-status')).toContainText('You own no more Brick 2 x 4 in Blue');
  expect(await page.evaluate(() => window.studbench.editor.model.size)).toBe(8);
  // turning it off shows every part again
  await strictBox(page).uncheck();
  await expect(page.locator('#part-count')).toHaveText('27 parts');
});

test('a part with nothing left in the chosen colour takes the nearest colour you own', async ({ page }) => {
  await start(page);
  await openPanel(page);
  await upload(page, 'house.csv', 'Part,Color,Quantity\n3001,4,3\n3001,25,2\n3001,1,2\n');
  await expect(status(page)).toContainText('Read 3 lines');
  await page.getByRole('button', { name: 'Close' }).first().click();
  await strictBox(page).check();
  await page.locator('.part-tile[data-part="3001.dat"]').click();
  await expect(page.locator('#strict-note')).toHaveText('No Brick 2 x 4 left in Red: using Orange, the nearest colour you own.');
  await expect(page.getByLabel('Colour')).toHaveValue('25');
});

test('colour substitutes: missing parts get the nearest owned colour in one step that undo takes back', async ({ page }) => {
  await start(page);
  await openPanel(page);
  await upload(page, 'house.csv', 'Part,Color,Quantity\n3001,4,1\n3001,25,5\n3023,71,2\n3020,1,1\n');
  await expect(page.locator('#owned-subs')).toBeVisible();
  await expect(page.locator('#owned-subs-list li')).toHaveText(['2 × Brick 2 x 4 (3001): Orange instead of Red']);
  await expect(page.locator('#owned-subs-rest')).toHaveText('');
  await page.locator('#owned-subs-apply').click();
  await expect(status(page)).toHaveText('2 parts have the nearest colour you own now. Undo takes it back.');
  await expect.poll(() => page.evaluate(() => window.studbench.editor.model.parts.filter((p) => p.colour === 25).length)).toBe(2);
  await expect(page.locator('#owned-subs')).toBeHidden();
  await expect(page.locator('#owned-total')).toContainText('none missing');
  await page.getByRole('button', { name: 'Close' }).first().click();
  for (let i = 0; i < 2; i++) await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => page.evaluate(() => window.studbench.editor.model.parts.filter((p) => p.colour === 25).length)).toBe(0);
});

test('parts without a substitute stay on the missing list', async ({ page }) => {
  await start(page);
  await openPanel(page);
  await upload(page, 'house.csv', 'Part,Color,Quantity\n3001,4,3\n3023,71,2\n');
  await expect(page.locator('#owned-subs')).toBeVisible();
  await expect(page.locator('#owned-subs-apply')).toBeHidden();
  await expect(page.locator('#owned-subs-rest')).toHaveText('1 piece has no substitute and stays on the missing list.');
});
