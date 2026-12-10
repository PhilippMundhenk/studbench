import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, ready, LOAD } from './fixtures.js';
import { FIXTURE_LIBRARY, libraryZip, makeZip } from '../helpers/zip.js';

// serves the fixture library at ldraw/, as the container does after a download
async function serveLibrary(page, when = () => true) {
  await page.route('**/ldraw/**', (route) => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname.replace(/^\/ldraw\//, ''));
    if (!when()) return route.fulfill({ status: 404, body: 'Not found' });
    try {
      return route.fulfill({ status: 200, contentType: 'text/plain', body: readFileSync(join(FIXTURE_LIBRARY, path)) });
    } catch {
      return route.fulfill({ status: 404, body: 'Not found' });
    }
  });
}

// the container's api/ldraw-download and api/ldraw-status, simulated
async function simulateDownload(page, { start = { status: 202, body: { state: 'running' } }, states = [] }) {
  const seen = { posts: 0, polls: 0 };
  await page.route('**/api/ldraw-download', (route) => {
    seen.posts += 1;
    seen.header = route.request().headers()['x-studbench'];
    const body = typeof start.body === 'string' ? start.body : JSON.stringify(start.body);
    return route.fulfill({ status: start.status, contentType: 'application/json', body });
  });
  await page.route('**/api/ldraw-status', (route) => {
    const state = states[Math.min(seen.polls, states.length - 1)] ?? { state: 'idle' };
    seen.polls += 1;
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ total: 0, bytes: 0, ...state }) });
  });
  return seen;
}

const MB = 1000 * 1000;
const panel = (page) => page.locator('#library-panel');
const status = (page) => page.locator('#library-status');
const library = (page) => expect(page.locator('html')).toHaveAttribute('data-library', /.+/, LOAD);

test('without a parts library the first-run panel explains both ways; the footer credits LDraw', async ({ page }) => {
  await ready(page);
  await library(page);
  await expect(page.locator('html')).toHaveAttribute('data-library', 'none', LOAD);
  await expect(panel(page)).toBeVisible();
  await expect(panel(page).getByRole('heading')).toHaveText('No parts library yet');
  await expect(panel(page)).toContainText('CC BY 4.0, about 140 MB');
  await expect(page.getByRole('button', { name: 'Download to the server' })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Open complete.zip…' })).toBeEnabled();
  await expect(page.locator('#library-close')).toBeHidden();
  const footer = page.locator('footer');
  await expect(footer).toContainText('LDraw parts library');
  await expect(footer.getByRole('link', { name: 'CC BY 4.0' })).toHaveAttribute('href', 'https://creativecommons.org/licenses/by/4.0/');
  // the library's parts are under CC BY 2.0 and CC BY 4.0, per file (#149): both are named and linked
  await expect(footer).toContainText('licensed under CC BY 2.0 and CC BY 4.0');
  await expect(footer.getByRole('link', { name: 'CC BY 2.0' })).toHaveAttribute('href', 'https://creativecommons.org/licenses/by/2.0/');
  await expect(panel(page).getByRole('link', { name: 'CC BY 2.0' })).toHaveAttribute('href', 'https://creativecommons.org/licenses/by/2.0/');
  await expect(panel(page).getByRole('link', { name: 'CC BY 4.0' })).toHaveAttribute('href', 'https://creativecommons.org/licenses/by/4.0/');
  await expect(footer).toContainText('LDraw is a trademark owned and licensed by the Estate of James Jessiman.');
  expect(await page.evaluate(() => window.studbench.library)).toBeNull();
});

test('a library on the server is used at once and parts load from it', async ({ page }) => {
  await serveLibrary(page);
  await ready(page);
  await expect(page.locator('html')).toHaveAttribute('data-library', 'server', LOAD);
  await expect(panel(page)).toBeHidden();
  await expect(page.locator('#library-state')).toHaveText('on the server');
  const part = await page.evaluate(async () => {
    const lib = window.studbench.library;
    const group = await lib.loadPart('3001.dat', 4);
    const again = await lib.loadPart('3001.DAT', 4); // cached, a copy
    let meshes = 0;
    group.traverse((o) => { if (o.isMesh) meshes += 1; });
    const box = new window.studbench.view.THREE.Box3().setFromObject(group);
    return { meshes, files: lib.files, copy: again !== group, size: box.getSize(new window.studbench.view.THREE.Vector3()).toArray() };
  });
  expect(part.meshes).toBeGreaterThan(0);
  expect(part.files).toBeGreaterThanOrEqual(2); // 3001.dat and stud.dat (the palette's pictures may load more meanwhile)
  expect(part.copy).toBe(true);
  expect(part.size[0]).toBeCloseTo(80);
  const missing = await page.evaluate(() => window.studbench.library.loadPart('9999.dat').then(() => 'loaded', (err) => err.message));
  expect(missing).toContain('Part 9999.dat is not in the parts library');
});

test('opening complete.zip keeps the library in the browser across a reload', async ({ page }) => {
  await ready(page);
  await library(page);
  await page.locator('#library-file').setInputFiles({ name: 'complete.zip', mimeType: 'application/zip', buffer: libraryZip() });
  await expect(page.locator('html')).toHaveAttribute('data-library', 'zip', LOAD);
  await expect(panel(page)).toBeHidden();
  await expect(page.locator('#library-state')).toHaveText('in this browser');
  const meshes = async () => page.evaluate(async () => {
    const group = await window.studbench.library.loadPart('3023.dat', 1);
    let n = 0;
    group.traverse((o) => { if (o.isMesh) n += 1; });
    return n;
  });
  expect(await meshes()).toBeGreaterThan(0);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-library', 'zip', LOAD);
  await expect(panel(page)).toBeHidden();
  expect(await meshes()).toBeGreaterThan(0);

  // the menu opens the panel again (to update the library); Close hides it
  await page.locator('.menu summary').click();
  await page.getByRole('button', { name: 'Get the parts library…' }).click();
  await expect(panel(page)).toBeVisible();
  await expect(panel(page).getByRole('heading')).toHaveText('Parts library');
  await expect(page.getByRole('button', { name: 'Download to the server' })).toBeFocused();
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(panel(page)).toBeHidden();
});

test('a zip that is not the parts library is refused with what to do', async ({ page }) => {
  await ready(page);
  await library(page);
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Open complete.zip…' }).click();
  await (await chooser).setFiles({ name: 'photos.zip', mimeType: 'application/zip', buffer: makeZip([{ name: 'a.txt', data: 'x' }]) });
  await expect(status(page)).toContainText('not the LDraw parts library');
  await expect(status(page)).toHaveAttribute('data-state', 'error');
  await expect(page.getByRole('button', { name: 'Open complete.zip…' })).toBeEnabled();
  await expect(page.locator('html')).toHaveAttribute('data-library', 'none', LOAD);
});

test('a damaged library kept in the browser is dropped with a message', async ({ page }) => {
  await ready(page);
  await library(page);
  await page.evaluate(async () => {
    const store = await import('/js/store.js');
    await store.saveFile(store.LIBRARY_KEY, new Blob(['not a zip']));
  });
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-library', 'none', LOAD);
  await expect(status(page)).toContainText('could not be read');
  expect(await page.evaluate(async () => {
    const store = await import('/js/store.js');
    return store.loadFile(store.LIBRARY_KEY);
  })).toBeNull();
});

test('the download button runs the container download with progress, then uses the library', async ({ page }) => {
  let done = false;
  await serveLibrary(page, () => done);
  const seen = await simulateDownload(page, {
    states: [
      { state: 'idle' }, // the check at start
      { state: 'running', bytes: 5 * MB, total: 0 },
      { state: 'running', bytes: 52 * MB, total: 137 * MB },
      { state: 'verifying', bytes: 137 * MB, total: 137 * MB },
      { state: 'done' },
    ],
  });
  await ready(page);
  await library(page);
  await page.route('**/api/ldraw-status', async (route) => {
    if (seen.polls >= 4) done = true;
    return route.fallback();
  });
  await page.getByRole('button', { name: 'Download to the server' }).click();
  await expect(status(page)).toHaveText('Downloading the parts library: 5 MB');
  await expect(page.getByRole('button', { name: 'Download to the server' })).toBeDisabled();
  await expect(status(page)).toHaveText('Downloading the parts library: 52 of 137 MB');
  expect(await page.locator('#library-progress').evaluate((p) => p.value / p.max)).toBeCloseTo(52 / 137);
  await expect(status(page)).toHaveText('Checking and unpacking the parts library…');
  await expect(page.locator('html')).toHaveAttribute('data-library', 'server', LOAD);
  await expect(panel(page)).toBeHidden();
  expect(seen.posts).toBe(1);
  expect(seen.header).toBe('download');
});

test('a reload during a download shows its progress; a failed download says why', async ({ page }) => {
  await simulateDownload(page, {
    states: [
      { state: 'running', bytes: 20 * MB, total: 137 * MB },
      { state: 'error', message: 'The download failed (curl error 6). Check that the server can reach library.ldraw.org.' },
    ],
  });
  await ready(page);
  await expect(status(page)).toHaveText('Downloading the parts library: 20 of 137 MB');
  await expect(status(page)).toContainText('curl error 6');
  await expect(status(page)).toHaveAttribute('data-state', 'error');
  await expect(page.getByRole('button', { name: 'Download to the server' })).toBeEnabled();
});

for (const [name, start, states, message] of [
  ['without the container helper', { status: 404, body: 'Not found' }, [], 'This server cannot download the parts library'],
  ['turned off by the administrator', { status: 403, body: { error: 'The download is turned off on this server.' } }, [], 'turned off on this server'],
  ['with a server error', { status: 500, body: 'oops' }, [], 'The server answered 500'],
  ['when the library is not served after the download', { status: 409, body: { state: 'running' } }, [{ state: 'idle' }, { state: 'done' }], 'cannot be read: ldraw/LDConfig.ldr answered 404'],
]) {
  test(`the download explains what to do ${name}`, async ({ page }) => {
    await simulateDownload(page, { start, states });
    await ready(page);
    await library(page);
    await page.getByRole('button', { name: 'Download to the server' }).click();
    await expect(status(page)).toContainText(message);
    await expect(page.getByRole('button', { name: 'Open complete.zip…' })).toBeEnabled();
  });
}

test('a finished download whose library cannot be read says so at start, with the HTTP status (#95)', async ({ page }) => {
  await simulateDownload(page, { states: [{ state: 'done' }] });
  await page.route('**/ldraw/LDConfig.ldr', (route) => route.fulfill({ status: 403, body: 'Forbidden' }));
  await ready(page);
  await expect(panel(page)).toBeVisible();
  await expect(status(page)).toContainText('the parts library cannot be read: ldraw/LDConfig.ldr could not be read: The parts library answered 403');
  await expect(status(page)).toHaveAttribute('data-state', 'error');
});
