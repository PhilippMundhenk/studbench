// Studstash by address (#97): the owned parts are loaded from a simulated Studstash (CORS, token,
// refusals) and a model is sent as a MOC. The simulator is tests/helpers/studstash-sim.js; the page
// may connect to it because tools/serve.js adds its origin to the Content-Security-Policy.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, ready, axe } from './fixtures.js';
import { FIXTURE_LIBRARY } from '../helpers/zip.js';
import { PORT, STUDSTASH_PORT } from '../../playwright.config.js';

const SIM = `http://127.0.0.1:${STUDSTASH_PORT}`;
const PAGE = `http://127.0.0.1:${PORT}`;
const PARTS = [{ part: '3001', color: '4', quantity: 2, missing: 0 }, { part: '3023', color: '71', quantity: 5, missing: 0 }];

async function setup(page, sim = {}, config = { studstashUrl: `${SIM}/` }) {
  await page.request.post(`${SIM}/__setup`, { data: { origins: [PAGE], token: 'bench-token-4711', parts: PARTS, ...sim } });
  await page.route('**/config.json', (route) => route.fulfill({ json: config }));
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

const imports = async (page) => (await page.request.get(`${SIM}/__imports`)).json();
const openPanel = (page) => page.getByRole('button', { name: 'Used vs. owned' }).click();
const status = (page) => page.locator('#studstash-status');
const cells = (page) => page.locator('#owned-rows tr').evaluateAll((trs) => trs.map((tr) => [...tr.children].map((td) => td.textContent)));

test('the panel loads the parts from Studstash by itself, refreshes and filters by tag', async ({ page }) => {
  await setup(page, { tagParts: { kids: [{ part: '3001', color: '4', quantity: 9 }] } });
  await openPanel(page);
  await expect(status(page)).toHaveText('Loaded 2 lines from Studstash.');
  await expect(page.locator('#studstash-where')).toHaveText(`Studstash at ${SIM}/`);
  await expect(page.locator('#studstash-loaded')).toHaveText(/^Last loaded \d\d:\d\d\.$/);
  expect(await cells(page)).toEqual([
    ['Brick 2 x 4 (3001)', 'Red', '3', '2', '1'],
    ['Plate 2 x 4 (3020)', 'Blue', '1', '0', '1'],
    ['Plate 1 x 2 (3023)', 'Light Bluish Grey', '2', '5', '0'],
  ]);
  await axe(page);
  // only what we have follows the live parts
  await expect(page.getByLabel('Only what we have')).toBeEnabled();
  // a tag filter and the refresh button
  await page.locator('#studstash-tag').fill('kids');
  await page.locator('#studstash-tag').press('Tab');
  await page.getByRole('button', { name: 'Load from Studstash' }).click();
  await expect(status(page)).toHaveText('Loaded 1 lines from Studstash.');
  await expect(page.locator('#owned-total')).toHaveText('Total: 6 pieces used, 3 owned, 3 missing.');
  expect(await page.evaluate(() => localStorage.getItem('studbench.studstashTag'))).toBe('kids');
  // the file import is still there as the fallback
  await expect(page.getByRole('button', { name: 'Import Studstash export…' })).toBeVisible();
});

test('the token and the tag are remembered in this browser', async ({ page }) => {
  await setup(page);
  await openPanel(page);
  await page.locator('#studstash-token').fill('bench-token-4711');
  await page.locator('#studstash-token').press('Tab');
  await page.locator('#studstash-tag').fill('kids');
  await page.locator('#studstash-tag').press('Tab');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-ready', 'true');
  await openPanel(page);
  await expect(page.locator('#studstash-token')).toHaveValue('bench-token-4711');
  await expect(page.locator('#studstash-token')).toHaveAttribute('type', 'password');
  await expect(page.locator('#studstash-tag')).toHaveValue('kids');
});

test('failures are explained in plain words and the file import still works', async ({ page }) => {
  await setup(page, { origins: [] });
  await openPanel(page);
  await expect(status(page)).toHaveText(`Studstash does not allow this address yet. In Studstash open Settings and add ${PAGE} to "Addresses that may use Studstash".`);
  await expect(status(page)).toHaveAttribute('data-state', 'error');
  await page.request.post(`${SIM}/__setup`, { data: { origins: [PAGE], parts: [] } });
  await page.getByRole('button', { name: 'Load from Studstash' }).click();
  await expect(status(page)).toContainText('Studstash has no parts yet');
  await page.request.post(`${SIM}/__setup`, { data: { origins: [PAGE], mode: 'error' } });
  await page.getByRole('button', { name: 'Load from Studstash' }).click();
  await expect(status(page)).toContainText('answered with an error (boom)');
  // the file import is the fallback
  await page.locator('#owned-file').setInputFiles({ name: 'house.csv', mimeType: 'text/plain', buffer: Buffer.from('Part,Color,Quantity\n3001,4,2\n') });
  await expect(page.locator('#owned-status')).toHaveText('Read 1 lines from house.csv.');
});

test('an address nobody answers at says so', async ({ page }) => {
  await setup(page, {}, { studstashUrl: 'http://127.0.0.1:8129/' });
  await openPanel(page);
  await expect(status(page)).toContainText('Studstash did not answer at http://127.0.0.1:8129/');
});

test('the model is sent as a MOC with the token', async ({ page }) => {
  await setup(page);
  await page.locator('#model-name').fill('Tower');
  await openPanel(page);
  await page.locator('#studstash-token').fill('bench-token-4711');
  await page.locator('#studstash-token').press('Tab');
  await page.getByRole('button', { name: 'Close' }).first().click();
  await page.getByRole('button', { name: 'Send to Studstash' }).click();
  await expect(page.locator('#edit-status')).toContainText('Sent "Tower" to Studstash: 6 pieces in 3 part and colour lines. It is a new MOC there.');
  const [sent] = await imports(page);
  expect(sent).toMatchObject({ name: 'Tower', source: 'Studbench', fileName: 'Tower-parts.csv', token: 'bench-token-4711' });
  expect(sent.csv).toBe('Part,Color,Quantity\n3001,4,3\n3020,1,1\n3023,71,2\n');
});

test('sending without the right token, to an old Studstash or with an empty model says why', async ({ page }) => {
  await setup(page);
  const send = page.getByRole('button', { name: 'Send to Studstash' });
  await send.click();
  await expect(page.locator('#edit-status')).toContainText('only accepts this with its integration token');
  await expect(page.locator('#edit-status')).toContainText('You can still save the parts list as a file and import it in Studstash.');
  await openPanel(page);
  await page.locator('#studstash-token').fill('wrong');
  await page.locator('#studstash-token').press('Tab');
  await page.getByRole('button', { name: 'Close' }).first().click();
  await send.click();
  await expect(page.locator('#edit-status')).toContainText('did not accept the integration token');
  await page.request.post(`${SIM}/__setup`, { data: { origins: [PAGE], mode: 'old' } });
  await send.click();
  await expect(page.locator('#edit-status')).toContainText('does not offer the Studbench connection');
  expect(await imports(page)).toEqual([]);
  await page.evaluate(() => { for (const p of [...window.studbench.editor.model.parts]) window.studbench.editor.model.remove(p.id); });
  await send.click();
  await expect(page.locator('#edit-status')).toHaveText('The model has no parts yet, so there is nothing to send.');
});

test('parts that have no Rebrickable number are left out and only unmappable parts give a message', async ({ page }) => {
  await setup(page);
  await page.evaluate(() => window.studbench.editor.model.add({ part: '3003.dat', colour: 99999, position: { x: 600, y: -24, z: 0 } }));
  await openPanel(page);
  await page.locator('#studstash-token').fill('bench-token-4711');
  await page.locator('#studstash-token').press('Tab');
  await page.getByRole('button', { name: 'Close' }).first().click();
  await page.getByRole('button', { name: 'Send to Studstash' }).click();
  await expect(page.locator('#edit-status')).toContainText('Some parts were left out.');
  expect((await imports(page))[0].csv).toBe('Part,Color,Quantity\n3001,4,3\n3020,1,1\n3023,71,2\n');
});

test('without an address nothing of the connection is shown and nothing is requested', async ({ page }) => {
  const requested = [];
  page.on('request', (r) => { if (r.url().startsWith(SIM)) requested.push(r.url()); });
  await setup(page, {}, {});
  await openPanel(page);
  await expect(page.locator('#studstash-box')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Send to Studstash' })).toBeHidden();
  await expect(page.locator('#owned-intro')).toBeVisible();
  expect(requested.filter((u) => !u.includes('__'))).toEqual([]);
});
