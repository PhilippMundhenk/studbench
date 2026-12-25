// The Studstash address in the settings (#185): edited in the Used vs. owned panel, saved by api/studstash-url
// (here a stand-in that behaves like the CGI script: the PIN, the environment lock, validation) and used after a reload.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, ready, axe, action, LOAD } from './fixtures.js';
import { FIXTURE_LIBRARY } from '../helpers/zip.js';
import { PORT, STUDSTASH_PORT } from '../../playwright.config.js';

const SIM = `http://127.0.0.1:${STUDSTASH_PORT}`;
const PAGE = `http://127.0.0.1:${PORT}`;
const PIN = '4711';

/** server: { url, locked, pin } is the state of the stand-in; config.json follows it, as the CGI script rewrites it. */
async function start(page, server, extraConfig = {}) {
  await page.request.post(`${SIM}/__setup`, { data: { origins: [PAGE], parts: [{ part: '3001', color: '4', quantity: 2, missing: 0 }] } });
  const posts = [];
  await page.route('**/config.json', (route) => route.fulfill({ json: { studstashUrl: server.url, kids: { pin: server.pin ? 'set' : '' }, ...extraConfig } }));
  await page.route('**/api/studstash-url', (route) => {
    const request = route.request();
    if (request.method() === 'GET') return route.fulfill({ json: { url: server.url, locked: server.locked, pin: server.pin } });
    const sent = { header: request.headers()['x-studbench'], pin: request.headers()['x-studbench-pin'] ?? '', url: JSON.parse(request.postData()).url };
    posts.push(sent);
    if (server.locked) return route.fulfill({ status: 409, json: { error: 'locked' } });
    if (server.pin && sent.pin !== PIN) return route.fulfill({ status: 403, json: { error: 'pin' } });
    if (!/^(https?:\/\/[A-Za-z0-9.\-[\]:]+([/?#]\S*)?)?$/.test(sent.url)) return route.fulfill({ status: 400, json: { error: 'url' } });
    server.url = sent.url;
    return route.fulfill({ json: { ok: true, url: sent.url } });
  });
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
  return posts;
}

const field = (page) => page.locator('#studstash-address');
const status = (page) => page.locator('#studstash-address-status');
const save = (page) => page.getByRole('button', { name: 'Save address' });

test('the address is edited in the settings, saved on the server and used after a reload', async ({ page }) => {
  const server = { url: '', locked: false, pin: false };
  const posts = await start(page, server);
  await expect(page.locator('#studstash-link')).toBeHidden();
  await action(page, 'Used vs. owned');
  await expect(field(page)).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Test connection' })).toBeDisabled();
  await axe(page);
  // checked in the page first, then by the server
  await field(page).fill('studstash.lan');
  await save(page).click();
  await expect(status(page)).toContainText('must start with http');
  expect(posts).toEqual([]);
  await field(page).fill(`${SIM}/`);
  await save(page).click();
  await expect(status(page)).toHaveText('Saved. Reload the page to use the new address.');
  expect(posts).toEqual([{ header: 'studstash-url', pin: '', url: `${SIM}/` }]);
  await page.getByRole('button', { name: 'Reload' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-ready', 'true', LOAD);
  await expect(page.locator('#studstash-link')).toHaveAttribute('href', `${SIM}/`);
  await action(page, 'Used vs. owned');
  await expect(field(page)).toHaveValue(`${SIM}/`);
  await expect(page.locator('#studstash-where')).toHaveText(`Studstash at ${SIM}/`);
  // the connection of the new address works
  await page.getByRole('button', { name: 'Test connection' }).click();
  await expect(status(page)).toHaveText(`Studstash at ${SIM}/ answered with 1 lines.`);
  // and the address can be removed again
  await field(page).fill('');
  await save(page).click();
  await expect(status(page)).toContainText('no Studstash address');
  expect(server.url).toBe('');
});

test('the server refusing the address or failing is explained', async ({ page }) => {
  const server = { url: '', locked: false, pin: false };
  await start(page, server);
  await action(page, 'Used vs. owned');
  await page.route('**/api/studstash-url', (route) => (route.request().method() === 'POST' ? route.fulfill({ status: 500, json: { error: 'storage' } }) : route.fallback()));
  await field(page).fill(`${SIM}/`);
  await save(page).click();
  await expect(status(page)).toContainText('data folder');
  await expect(status(page)).toHaveAttribute('data-state', 'error');
  await page.route('**/api/studstash-url', (route) => (route.request().method() === 'POST' ? route.abort() : route.fallback()));
  await save(page).click();
  await expect(status(page)).toContainText('cannot be reached');
});

test('the environment sets the address: shown read-only', async ({ page }) => {
  const server = { url: `${SIM}/`, locked: true, pin: false };
  const posts = await start(page, server);
  await action(page, 'Used vs. owned');
  await expect(field(page)).toHaveValue(`${SIM}/`);
  await expect(field(page)).toHaveAttribute('readonly', '');
  await expect(page.locator('#studstash-address-locked')).toBeVisible();
  await expect(save(page)).toBeHidden();
  await expect(page.getByRole('button', { name: 'Test connection' })).toBeEnabled();
  expect(posts).toEqual([]);
});

test('with the grown-ups PIN set, saving asks for it', async ({ page }) => {
  const server = { url: '', locked: false, pin: true };
  const posts = await start(page, server);
  await page.route('**/api/kids-pin', (route) => route.fulfill(JSON.parse(route.request().postData()).pin === PIN ? { status: 200, json: { ok: true } } : { status: 403, json: { error: 'pin' } }));
  await action(page, 'Used vs. owned');
  await field(page).fill(`${SIM}/`);
  await save(page).click();
  await expect(page.locator('#pin-panel')).toBeVisible();
  await page.locator('#pin-input').fill('0000');
  await page.locator('#pin-ok').click();
  await expect(page.locator('#pin-status')).toHaveText('That PIN is not right. Try again.');
  await page.locator('#pin-input').fill(PIN);
  await page.locator('#pin-ok').click();
  await expect(status(page)).toContainText('Saved.');
  expect(posts).toEqual([{ header: 'studstash-url', pin: PIN, url: `${SIM}/` }]);
  expect(server.url).toBe(`${SIM}/`);
});

test('the service mode has no field and asks the server nothing', async ({ page }) => {
  const server = { url: '', locked: false, pin: false };
  const calls = [];
  page.on('request', (request) => { if (new URL(request.url()).pathname === '/api/studstash-url') calls.push(request.url()); });
  await start(page, server, { mode: 'service' });
  await action(page, 'Used vs. owned');
  await expect(page.locator('#studstash-address-box')).toBeHidden();
  expect(calls).toEqual([]);
});

test('without the setting on the server (a static host) there is no field', async ({ page }) => {
  await page.route('**/ldraw/**', (route) => route.fulfill({ status: 404, body: 'Not found' }));
  await ready(page);
  await action(page, 'Used vs. owned');
  await expect(page.locator('#studstash-address-box')).toBeHidden();
});
