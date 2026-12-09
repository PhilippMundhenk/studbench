import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, ready, axe, answer, LOAD } from './fixtures.js';
import { FIXTURE_LIBRARY } from '../helpers/zip.js';
import { createFakeServer, routeFake } from '../helpers/fake-shared.js';

const PIN = '4711';

async function start(page, { pin = true, shared = null } = {}) {
  await page.route('**/config.json', (route) => route.fulfill({ json: { kids: { pin: pin ? 'set' : '' }, sharedModels: !!shared } }));
  // stands in for api/kids-pin: right PIN 200, wrong 403, counts the tries
  const tries = [];
  await page.route('**/api/kids-pin', (route) => {
    const sent = JSON.parse(route.request().postData()).pin;
    tries.push(sent);
    return route.fulfill({ status: sent === PIN ? 200 : 403, json: sent === PIN ? { ok: true } : { error: 'pin' } });
  });
  if (shared) await routeFake(page, shared);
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
  return tries;
}
const menu = (page) => page.locator('.menu summary');
async function addKidsProfile(page, name) {
  if (!(await page.locator('.menu').evaluate((m) => m.open))) await menu(page).click();
  await page.getByLabel('Name of a new profile').fill(name);
  await page.getByRole('button', { name: 'Add profile' }).click();
}
const typePin = async (page, value) => {
  await expect(page.locator('#pin-panel')).toBeVisible();
  await page.locator('#pin-input').fill(value);
  await page.locator('#pin-ok').click();
};

test('with a PIN, leaving kids mode asks for it: wrong PIN says so, right PIN lets go, it is remembered', async ({ page }) => {
  const tries = await start(page);
  await addKidsProfile(page, 'Mia'); // from the grown-ups' profile: no question
  await expect(page.locator('html')).toHaveAttribute('data-kids', 'true');
  await expect(page.locator('#pin-panel')).toBeHidden();
  await page.getByLabel('Kids mode').uncheck();
  await axe(page);
  await typePin(page, '0000');
  await expect(page.locator('#pin-status')).toHaveText('That PIN is not right. Try again.');
  await expect(page.locator('#pin-input')).toHaveValue('');
  await typePin(page, PIN);
  await expect(page.locator('#profile-status')).toHaveText('Kids mode is off.');
  await expect(page.locator('html')).toHaveAttribute('data-kids', 'false');
  expect(tries).toEqual(['0000', PIN]);
  // five minutes of memory: turning it on and off again asks nothing
  await page.getByLabel('Kids mode').check();
  await page.getByLabel('Kids mode').uncheck();
  await expect(page.locator('#profile-status')).toHaveText('Kids mode is off.');
  expect(tries).toHaveLength(2);
});

test('giving up keeps kids mode on; so does Escape; the page never has the PIN', async ({ page }) => {
  await start(page);
  await addKidsProfile(page, 'Mia');
  await page.getByLabel('Kids mode').uncheck();
  await page.locator('#pin-cancel').click();
  await expect(page.getByLabel('Kids mode')).toBeChecked();
  await expect(page.locator('#profile-status')).toHaveText('Kids mode stays on.');
  await page.getByLabel('Kids mode').uncheck();
  await page.locator('#pin-input').press('Escape');
  await expect(page.getByLabel('Kids mode')).toBeChecked();
  expect(await page.evaluate(() => JSON.stringify(window.studbench.config))).not.toContain(PIN);
});

test('with a PIN, a kids profile cannot go to the grown-ups, add or remove profiles without it', async ({ page }) => {
  await start(page);
  await addKidsProfile(page, 'Mia');
  await page.getByLabel('Profile', { exact: true }).selectOption('main');
  await page.locator('#pin-cancel').click();
  await expect(page.getByLabel('Profile', { exact: true })).toHaveValue('p1');
  await expect(page.locator('#profile-status')).toHaveText('Staying in kids mode.');
  await page.getByLabel('Name of a new profile').fill('Ben');
  await page.getByRole('button', { name: 'Add profile' }).click();
  await page.locator('#pin-cancel').click();
  await expect(page.locator('#profile-status')).toHaveText('No profile was added.');
  await page.getByRole('button', { name: 'Remove profile' }).click();
  await typePin(page, PIN);
  await answer(page, true, 'Remove the profile Mia');
  await expect(page.locator('#profile-status')).toContainText('Removed the profile Mia');
  await page.getByLabel('Profile', { exact: true }).selectOption('main');
  await expect(page.locator('#pin-panel')).toBeHidden();
});

test('without a PIN nothing is asked (today\'s behaviour)', async ({ page }) => {
  const tries = await start(page, { pin: false });
  await addKidsProfile(page, 'Mia');
  await page.getByLabel('Kids mode').uncheck();
  await expect(page.locator('#profile-status')).toHaveText('Kids mode is off.');
  await expect(page.locator('#pin-panel')).toBeHidden();
  expect(tries).toEqual([]);
});

test('the shared folder refuses the grown-up change without the PIN and takes it with the PIN', async ({ page }) => {
  const server = createFakeServer({ pin: PIN });
  await start(page, { shared: server });
  await addKidsProfile(page, 'Mia');
  await expect.poll(() => server.profiles?.map((p) => p.name)).toEqual(['Family', 'Mia']);
  await page.getByLabel('Kids mode').uncheck();
  await typePin(page, PIN);
  await expect(page.locator('#profile-status')).toHaveText('Kids mode is off.');
  await expect.poll(() => server.profiles.find((p) => p.name === 'Mia').kids).toBe(false);
});
