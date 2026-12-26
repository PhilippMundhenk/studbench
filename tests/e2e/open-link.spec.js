// Opening an official set's model by a link (#146): Studstash's "Open in Studbench" goes to
// `/?open=<address of the file>`. The file comes from the simulated Studstash (tests/helpers/studstash-sim.js,
// CORS for the allowed origins only); the model is a hand-written stand-in (tests/fixtures/models/castle.mpd)
// with a submodel, steps, an author and a licence, and one part the library does not have.
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test, expect, ready, axe, action, answer, drawn, LOAD } from './fixtures.js';
import { FIXTURE_LIBRARY, libraryZip } from '../helpers/zip.js';
import { PORT, STUDSTASH_PORT } from '../../playwright.config.js';

const SIM = `http://127.0.0.1:${STUDSTASH_PORT}`;
const PAGE = `http://127.0.0.1:${PORT}`;
const CASTLE = readFileSync(resolve(import.meta.dirname, '../fixtures/models/castle.mpd'), 'utf8');
const FILE = `${SIM}/model-api.php?action=file&id=lego%2F6080&n=1`;
const link = (file = FILE) => `/?open=${encodeURIComponent(file)}`;
const status = (page) => page.locator('#edit-status');
const report = (page) => page.locator('#file-report');
const opened = (page, result = 'opened') => expect(page.locator('html')).toHaveAttribute('data-opened', result, LOAD);

async function library(page) {
  await page.route('**/ldraw/**', (route) => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname.replace(/^\/ldraw\//, ''));
    try {
      return route.fulfill({ status: 200, contentType: 'text/plain', body: readFileSync(join(FIXTURE_LIBRARY, path)) });
    } catch {
      return route.fulfill({ status: 404, body: 'Not found' });
    }
  });
}

async function setup(page, { origins = [PAGE], config = { studstashUrl: `${SIM}/` }, mode = '' } = {}) {
  await page.request.post(`${SIM}/__setup`, { data: { origins, mode, models: { 'lego/6080 1': { text: CASTLE, name: '6080 Little Castle.mpd' } } } });
  await page.route('**/config.json', (route) => route.fulfill({ json: config }));
  await library(page);
}

// the question comes once the parts library is there and the model kept in the browser is restored and drawn,
// which on a CI runner (SwiftShader) can take longer than the 5 s that answer() waits: wait for it like for the
// app's other signals (#140)
const question = (page) => expect(page.locator('#ask')).toBeVisible(LOAD);
const steps = (page) => page.evaluate(() => new Set(window.studbench.editor.model.parts.map((p) => p.step)).size);

test('a set model opens from Studstash with its groups, steps and credit; missing parts offer the library (#146)', async ({ page }) => {
  await setup(page);
  await ready(page, link());
  await opened(page);
  await expect.poll(() => drawn(page), LOAD).toBe(5);
  // the address leaves the bar: a reload shows the model kept in the browser
  expect(new URL(page.url()).search).toBe('');
  await expect(page.locator('#model-name')).toHaveValue('Little Castle');
  // the submodel is a group, the 0 STEP lines are the steps
  expect(await page.evaluate(() => window.studbench.editor.model.groups)).toEqual(['Tower']);
  expect(await steps(page)).toBe(4);
  // the credit with links to the licence text and to where the model came from
  await expect(report(page)).toBeVisible();
  const credit = page.locator('#file-report-credit');
  await expect(credit).toContainText('Model by Ann Builder [annb], licence: Licensed under CC BY 4.0 : see CAreadme.txt.');
  await expect(credit.getByRole('link', { name: 'CC BY 4.0' })).toHaveAttribute('href', 'https://creativecommons.org/licenses/by/4.0/');
  await expect(credit.getByRole('link', { name: `127.0.0.1:${STUDSTASH_PORT}` })).toHaveAttribute('href', FILE);
  // the part the library does not have: said, and the library is offered
  await expect(report(page)).toContainText('Parts not in your parts library: 1.');
  await expect(report(page)).toContainText('9999.dat: it is not in the parts library');
  await axe(page);
  await page.locator('#file-report-library').click();
  await expect(report(page)).toBeHidden();
  await expect(page.locator('#library-panel')).toBeVisible();
  await page.locator('#library-close').click();
  // the model's info in the menu has the same links
  await page.locator('.menu summary').click();
  const origin = page.locator('#model-origin');
  await expect(origin).toContainText('Author: Ann Builder [annb].');
  await expect(origin.getByRole('link', { name: 'CC BY 4.0' })).toBeVisible();
  await expect(origin.getByRole('link', { name: `127.0.0.1:${STUDSTASH_PORT}` })).toHaveAttribute('href', FILE);
  await page.locator('.menu summary').click();
  expect(await page.evaluate(() => window.studbench.files.origin)).toEqual({ author: 'Ann Builder [annb]', licence: 'Licensed under CC BY 4.0 : see CAreadme.txt', changed: false, modified: false });
  // saved unchanged it keeps the author's header
  const [download] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => document.getElementById('save-mpd').click())]);
  const saved = readFileSync(await download.path(), 'utf8');
  expect(saved).toContain('0 !LICENSE Licensed under CC BY 4.0 : see CAreadme.txt');
  expect(saved).toContain('0 Author: Ann Builder [annb]');
  // the steps are the step view of the instructions (#44)
  await action(page, 'Instructions');
  await expect(page.locator('#step-label')).toHaveText('Step 1 of 4');
  await page.locator('#step-next').click();
  await expect(page.locator('#step-label')).toHaveText('Step 2 of 4');
  await page.locator('#steps-close').click();
  expect(await page.evaluate(() => window.studbench.files.origin.changed)).toBe(false);
  // after a reload the kept model comes back, nothing is fetched again
  let fetched = 0;
  page.on('request', (r) => { if (r.url().startsWith(SIM)) fetched += 1; });
  await page.reload();
  // the page starts again: the editor is there once main.js says so (#207)
  await expect(page.locator('html')).toHaveAttribute('data-ready', 'true', LOAD);
  await expect.poll(() => drawn(page), LOAD).toBe(5);
  expect(fetched).toBe(0);
});

test('unsaved work is replaced only after asking (#146)', async ({ page }) => {
  await setup(page);
  await ready(page);
  await expect(page.locator('html')).toHaveAttribute('data-library', 'server', LOAD);
  await page.evaluate(() => window.studbench.editor.model.add({ part: '3003.dat', colour: 2, position: { x: 200, y: -24, z: 0 } }));
  await page.locator('#model-name').fill('My work');
  await expect(page.locator('html')).toHaveAttribute('data-autosave', 'saved', LOAD);
  await page.goto(link());
  await question(page);
  await answer(page, false, 'Open the model from the link?');
  await opened(page, 'kept');
  await expect(status(page)).toHaveText('The model from the link was not opened; your model stays.');
  expect(await page.evaluate(() => window.studbench.editor.model.parts.map((p) => p.part))).toEqual(['3003.dat']);
  await page.goto(link());
  await question(page);
  await answer(page, true, '"My work" is not kept in this browser');
  await opened(page);
  await expect.poll(() => drawn(page), LOAD).toBe(5);
  // a model kept in the browser as it is: nothing to lose, no question
  await page.locator('.menu summary').click();
  await page.getByRole('button', { name: 'Keep current' }).click();
  await page.locator('.menu summary').click();
  await page.goto(link());
  await opened(page);
  await expect(page.locator('#ask')).toBeHidden();
});

test('a link that cannot be opened says why in plain words (#146)', async ({ page }) => {
  // Studstash does not allow this Studbench: no CORS headers, the browser sees no answer
  await setup(page, { origins: [] });
  await ready(page, link());
  await opened(page, 'failed');
  await expect(status(page)).toHaveText(`The model could not be loaded from 127.0.0.1:${STUDSTASH_PORT}. Check that it is running and that it allows this Studbench address (in Studstash: the allowed Studbench addresses).`);
  await expect(report(page)).toContainText('The model could not be opened');
  await axe(page);
  // a model Studstash does not have
  await setup(page);
  await page.goto(link(`${SIM}/model-api.php?action=file&id=lego%2F1&n=1`));
  await opened(page, 'failed');
  await expect(status(page)).toHaveText(`127.0.0.1:${STUDSTASH_PORT} has no such model (any more).`);
  // Studstash fails
  await setup(page, { mode: 'error' });
  await page.goto(link());
  await opened(page, 'failed');
  await expect(status(page)).toHaveText(`127.0.0.1:${STUDSTASH_PORT} answered with an error (HTTP 500); the model was not opened.`);
  // an address that is neither this page nor the Studstash of the settings
  await page.goto(link('http://models.example.invalid/castle.mpd'));
  await opened(page, 'failed');
  await expect(status(page)).toHaveText(`Studbench opens models only from its own address and from the Studstash in its settings (127.0.0.1:${STUDSTASH_PORT}), not from models.example.invalid. If models.example.invalid is your Studstash, set it as the Studstash address (Used vs. owned / STUDBENCH_STUDSTASH_URL).`);
  await page.goto(link('javascript:alert(1)'));
  await opened(page, 'failed');
  await expect(status(page)).toHaveText('Studbench opens models only from http or https addresses, not from javascript:alert(1).');
});

test('without a parts library the model waits for it (#146)', async ({ page }) => {
  await page.request.post(`${SIM}/__setup`, { data: { origins: [PAGE], models: { 'lego/6080 1': { text: CASTLE, name: 'castle.mpd' } } } });
  await page.route('**/config.json', (route) => route.fulfill({ json: { studstashUrl: `${SIM}/` } }));
  await page.route('**/ldraw/**', (route) => route.fulfill({ status: 404, body: 'Not found' }));
  await ready(page, link());
  await expect(page.locator('#library-panel')).toBeVisible(LOAD);
  await expect(status(page)).toHaveText(`The model from 127.0.0.1:${STUDSTASH_PORT} is loaded. It opens as soon as the parts library is there.`);
  // the user opens a complete.zip: the model opens
  await page.locator('#library-file').setInputFiles({ name: 'complete.zip', mimeType: 'application/zip', buffer: libraryZip() });
  await opened(page);
  await expect.poll(() => drawn(page), LOAD).toBe(5);
});

test('service mode opens only from its own address (#146, #111)', async ({ page }) => {
  await setup(page, { config: { mode: 'service', studstashUrl: `${SIM}/` } });
  await page.route('**/models/castle.mpd', (route) => route.fulfill({ status: 200, contentType: 'text/plain', body: CASTLE }));
  await ready(page, link());
  await opened(page, 'failed');
  await expect(status(page)).toHaveText(`This public Studbench opens models only from its own address, not from 127.0.0.1:${STUDSTASH_PORT}. Save the model as a file and open it here instead.`);
  await page.goto(link(`${PAGE}/models/castle.mpd`));
  await opened(page);
  await expect.poll(() => drawn(page), LOAD).toBe(5);
  await expect(page.locator('#model-name')).toHaveValue('Little Castle');
});

test('the Studstash address saved in the page is the one that counts after a reload (#146, #185)', async ({ page }) => {
  // config.json still has no address; the server's setting (api/studstash-url) has the one saved in the page
  await setup(page, { config: { studstashUrl: '' } });
  await page.route('**/api/studstash-url', (route) => route.fulfill({ json: { url: `${SIM}/`, locked: false, pin: false } }));
  await ready(page, link());
  await opened(page);
  await expect.poll(() => drawn(page), LOAD).toBe(5);
  // removed in the page: the same link is refused in plain words
  await page.route('**/api/studstash-url', (route) => route.fulfill({ json: { url: '', locked: false, pin: false } }));
  await page.goto(link());
  await opened(page, 'failed');
  // the model kept in the browser comes back with the parts library; the refusal is still what the line says (#230)
  await expect.poll(() => drawn(page), LOAD).toBe(5);
  await expect(status(page)).toHaveText(`Studbench opens models only from its own address, not from 127.0.0.1:${STUDSTASH_PORT}. If 127.0.0.1:${STUDSTASH_PORT} is your Studstash, set it as the Studstash address (Used vs. owned / STUDBENCH_STUDSTASH_URL).`);
});
