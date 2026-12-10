// Live reload (#147): a model changed through the MCP server shows up in the browser that has it open,
// and the grown-ups rule for kids profiles (ai.kids; changing it needs the PIN).
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, expect, ready, LOAD } from './fixtures.js';
import { FIXTURE_LIBRARY } from '../helpers/zip.js';
import { createFakeServer, routeFake } from '../helpers/fake-shared.js';
import { createBuilder } from '../../tools/mcp/builder.js';
import { openLibrary } from '../../tools/mcp/library.js';
import { openWorkspace } from '../../tools/mcp/workspace.js';

const PIN = '4711';
const PROFILES = [{ id: 'main', name: 'Family', kids: false }, { id: 'p1', name: 'Mia', kids: true }];

/** The MCP server's side: the real builder on a models folder, copied into the fake api/models after each change. */
async function mcp(server, profile = 'main') {
  const workspace = openWorkspace(mkdtempSync(join(tmpdir(), 'sb-live-')));
  const builder = createBuilder({ workspace, library: openLibrary(FIXTURE_LIBRARY), config: { profile, baseplate: '32x32', baseplateColour: 71 } });
  const publish = async () => {
    for (const m of await workspace.list(profile)) {
      const stored = await workspace.read(profile, m.name);
      server.models[profile] ??= {};
      server.models[profile][m.stem] = { name: m.name, ldr: stored.ldr, rev: (server.models[profile][m.stem]?.rev ?? 0) + 1 };
    }
  };
  return { builder, publish };
}

async function start(page, server, { kids = false, pin = false } = {}) {
  await page.route('**/config.json', (route) => route.fulfill({ json: { sharedModels: true, kids: { pin: pin ? 'set' : '' }, ai: { liveReload: true, kids: false, pollSeconds: 1 } } }));
  await page.route('**/api/kids-pin', (route) => {
    const ok = JSON.parse(route.request().postData()).pin === PIN;
    return route.fulfill({ status: ok ? 200 : 403, json: ok ? { ok: true } : { error: 'pin' } });
  });
  await page.route('**/ldraw/**', (route) => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname.replace(/^\/ldraw\//, ''));
    try {
      return route.fulfill({ status: 200, contentType: 'text/plain', body: readFileSync(join(FIXTURE_LIBRARY, path)) });
    } catch {
      return route.fulfill({ status: 404, body: 'Not found' });
    }
  });
  await routeFake(page, server);
  if (kids) await page.addInitScript((list) => localStorage.setItem('studbench.profiles', JSON.stringify({ active: 'p1', list })), PROFILES);
  await ready(page);
  await expect(page.locator('html')).toHaveAttribute('data-library', 'server', LOAD);
}
const size = (page) => page.evaluate(() => window.studbench.editor.model.size);
const openKept = (page, name) => page.evaluate((n) => window.studbench.files.openKept(n), name);

test('a model built through MCP shows up live in the browser that has it open', async ({ page }) => {
  const server = createFakeServer({ now: () => Math.floor(Date.now() / 1000), profiles: PROFILES });
  const { builder, publish } = await mcp(server);
  await builder.newModel({ name: 'Tower' });
  await builder.placePart({ part: '3001', colour: 'red', on_baseplate: { column: 14, row: 15 } });
  await publish();
  await start(page, server);
  await expect(page.locator('#ai-kids-row')).toBeAttached();
  expect(await openKept(page, 'Tower')).toBe(true);
  expect(await size(page)).toBe(1);

  await builder.placePart({ part: '3003', colour: 'blue', on_top_of: { part: 1, column: 1 } });
  await publish();
  await expect.poll(() => size(page), LOAD).toBe(2);
  await expect(page.locator('#edit-status')).toContainText('Tower was changed elsewhere and is shown again: 2 parts', LOAD);
  expect(await page.evaluate(() => window.studbench.editor.model.parts.map((p) => p.colour))).toEqual([4, 1]);

  // a change made here first is not overwritten: a note instead
  await page.evaluate(() => window.studbench.editor.model.add({ part: '3023.dat', colour: 14, position: { x: 100, y: -8, z: 100 } }));
  await builder.removePart({ id: 2 });
  await publish();
  await expect(page.locator('#edit-status')).toContainText('Tower was changed elsewhere. Keep or undo your changes here', LOAD);
  expect(await size(page)).toBe(3);
});

test('kids profiles do not live-load AI changes unless a grown-up allows it with the PIN', async ({ page, browser }) => {
  const server = createFakeServer({ now: () => Math.floor(Date.now() / 1000), profiles: PROFILES });
  const { builder, publish } = await mcp(server, 'p1');
  await builder.newModel({ name: 'Car' });
  await builder.placePart({ part: '3001', colour: 'red', on_baseplate: { column: 0, row: 0 } });
  await publish();

  // in the kids profile: nothing live
  await start(page, server, { kids: true, pin: true });
  expect(await page.evaluate(() => window.studbench.profiles.kids)).toBe(true);
  expect(await openKept(page, 'Car')).toBe(true);
  await builder.placePart({ part: '3001', colour: 'blue', on_top_of: { part: 1 } });
  await publish();
  await page.waitForTimeout(2500); // more than two looks at one second
  expect(await size(page)).toBe(1);

  // a grown-up (another browser, grown-up profile) allows it; cancelling the PIN changes nothing
  const grown = await (await browser.newContext()).newPage();
  await start(grown, server, { pin: true });
  const box = grown.locator('#ai-kids');
  await expect(box).not.toBeChecked();
  await box.dispatchEvent('click');
  await expect(grown.locator('#pin-panel')).toBeVisible();
  await grown.locator('#pin-cancel').click();
  await expect(box).not.toBeChecked();
  await expect(grown.locator('#profile-status')).toHaveText('The setting stays as it was.');
  await box.dispatchEvent('click');
  await grown.locator('#pin-input').fill(PIN);
  await grown.locator('#pin-ok').click();
  await expect(box).toBeChecked();
  await expect(grown.locator('#profile-status')).toHaveText('AI changes now show live in kids profiles.');
  expect(await grown.evaluate(() => localStorage.getItem('studbench.ai.kids'))).toBe('true');
  await box.dispatchEvent('click'); // the PIN is remembered for a few minutes
  await expect(box).not.toBeChecked();
  await expect(grown.locator('#profile-status')).toHaveText('AI changes do not show live in kids profiles.');
  await grown.context().close();

  // this browser's choice (as a grown-up set it here) lets the kids profile follow
  await page.evaluate(() => localStorage.setItem('studbench.ai.kids', 'true'));
  await expect.poll(() => size(page), LOAD).toBe(2);
});

test('without ai.liveReload nothing is checked and the setting is not shown', async ({ page }) => {
  const server = createFakeServer({ profiles: PROFILES });
  await page.route('**/config.json', (route) => route.fulfill({ json: { sharedModels: true } }));
  await routeFake(page, server);
  await ready(page);
  expect(await page.evaluate(() => window.studbench.live)).toBe(null);
  await expect(page.locator('#ai-kids-row')).toBeHidden();
});
