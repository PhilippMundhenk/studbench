// "Design with AI" (#148): the panel, the chat of the MCP server (tools/mcp/chat.js, the real one)
// with a fake provider instead of a real AI, the model following live, the settings with the PIN,
// the grown-ups rule for kids profiles, and that nothing from Rebrickable goes out. api/ai-chat (the
// container's relay, tested in tools/container-smoke.sh) is played by page.route.
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, expect, ready, LOAD, axe, action } from './fixtures.js';
import { guard } from './guard.js';
import { FIXTURE_LIBRARY } from '../helpers/zip.js';
import { createFakeServer, routeFake } from '../helpers/fake-shared.js';
import { createChat } from '../../tools/mcp/chat.js';
import { CHAT_DEFAULTS, applyChange, publicView } from '../../tools/mcp/chat-config.js';
import { createMcpServer } from '../../tools/mcp/server.js';
import { openLibrary } from '../../tools/mcp/library.js';
import { openWorkspace } from '../../tools/mcp/workspace.js';

const PIN = '4711';
const PROFILES = [{ id: 'main', name: 'Family', kids: false }, { id: 'p1', name: 'Mia', kids: true }];
const KEY = 'sk-e2e-never-in-the-page';

const use = (id, name, input) => ({ type: 'tool_use', id, name, input });
const calls = (...blocks) => ({ content: blocks, stop_reason: 'tool_use' });
const said = (text, stop = 'end_turn') => ({ content: [{ type: 'text', text }], stop_reason: stop });

/**
 * The server's side: the real chat on a models folder with a fake Anthropic API (`answers`), copied
 * into the fake api/models after each message, and api/ai-chat as the container passes it on.
 */
function backend(server, { answers = [], settings = {}, env = [] } = {}) {
  const workspace = openWorkspace(mkdtempSync(join(tmpdir(), 'sb-chat-e2e-')));
  const library = openLibrary(FIXTURE_LIBRARY);
  let current = { ...CHAT_DEFAULTS, key: KEY, model: 'test-model', ...settings };
  const provider = [];
  const fetchFn = async (url, init) => {
    provider.push(init.body);
    const next = answers.shift() ?? said('Done.');
    const body = typeof next === 'function' ? await next() : next;
    if (body instanceof Response) return body;
    return new Response(JSON.stringify(body), { status: 200 });
  };
  const chat = createChat({
    settings: () => current,
    makeServer: (profile) => createMcpServer({ workspace, library, config: { profile, baseplate: '32x32', baseplateColour: 71 } }),
    fetchFn,
  });
  const publish = async () => {
    for (const id of ['main', 'p1']) {
      for (const m of await workspace.list(id).catch(() => [])) {
        const stored = await workspace.read(id, m.name);
        server.models[id] ??= {};
        const old = server.models[id][m.stem];
        if (old?.ldr === stored.ldr) continue;
        server.models[id][m.stem] = { name: m.name, ldr: stored.ldr, rev: (old?.rev ?? 0) + 1 };
      }
    }
  };
  const seen = { sends: [], settings: [], statuses: [] };
  async function route(route) {
    const request = route.request();
    const query = new URL(request.url()).search.slice(1);
    if (query === 'status') {
      const body = publicView(current, env);
      seen.statuses.push(JSON.stringify(body));
      return route.fulfill({ json: body });
    }
    if (query === 'settings') {
      seen.settings.push({ pin: request.headers()['x-studbench-pin'], body: request.postDataJSON() });
      if (server.pin && request.headers()['x-studbench-pin'] !== PIN) return route.fulfill({ status: 403, json: { error: 'pin', message: 'That PIN is not right.' } });
      try {
        current = applyChange(current, env, request.postDataJSON()).settings;
      } catch (err) {
        return route.fulfill({ status: 400, json: { error: err.message } });
      }
      const body = publicView(current, env);
      seen.statuses.push(JSON.stringify(body));
      return route.fulfill({ json: body });
    }
    if (query.startsWith('forget=')) {
      chat.forget(decodeURIComponent(query.slice(7)));
      return route.fulfill({ json: { ok: true } });
    }
    const body = request.postDataJSON();
    seen.sends.push(body);
    const events = [];
    try {
      await chat.send(body, (e) => events.push(e));
    } catch (err) {
      if (!events.length) return route.fulfill({ status: err.status ?? 500, json: { error: err.message } }).catch(() => {});
      events.push({ type: 'error', message: err.message });
    }
    await publish();
    return route.fulfill({ status: 200, contentType: 'text/event-stream', body: events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join('') }).catch(() => {});
  }
  return { chat, provider, seen, route, publish, get settings() { return current; } };
}

async function start(page, server, chat, { kids = false, pin = false, liveReload = true, on = true } = {}) {
  server.pin = pin;
  await page.route('**/config.json', (route) => route.fulfill({ json: { sharedModels: true, kids: { pin: pin ? 'set' : '' }, ai: { liveReload, kids: false, pollSeconds: 1, chat: on } } }));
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
  await page.route((url) => url.pathname.endsWith('/api/ai-chat'), chat.route);
  await routeFake(page, server);
  if (kids) await page.addInitScript((list) => localStorage.setItem('studbench.profiles', JSON.stringify({ active: 'p1', list })), PROFILES);
  await ready(page);
  await expect(page.locator('html')).toHaveAttribute('data-library', 'server', LOAD);
}
const size = (page) => page.evaluate(() => window.studbench.editor.model.size);
async function ask(page, text) {
  await page.locator('#ai-input').fill(text);
  await page.locator('#ai-input').press('Enter');
}

test('a grown-up builds a model by chatting; it opens and follows live; nothing from Rebrickable goes out', async ({ page }) => {
  const server = createFakeServer({ now: () => Math.floor(Date.now() / 1000), profiles: PROFILES });
  const chat = backend(server, {
    answers: [
      calls({ type: 'text', text: 'I will build a red tower.' }, use('t1', 'new_model', { name: 'Red tower' })),
      calls(use('t2', 'place_part', { part: '3001', colour: 4, on_baseplate: { column: 14, row: 15 } }), use('t3', 'place_part', { part: '3001', colour: 4, on_top_of: { part: 1 } })),
      said('A red tower of two bricks.'),
      calls(use('t4', 'place_part', { part: '3003', colour: 1, on_top_of: { part: 2 } })),
      calls(use('t5', 'place_part', { part: '3001', colour: 4, on_baseplate: { column: 14, row: 15 } })),
      said('Added a blue brick on top. One brick did not fit.'),
    ],
  });
  await start(page, server, chat);
  await action(page, 'Design with AI');
  await expect(page.locator('#ai-panel')).toBeVisible();
  await expect(page.locator('#ai-where')).toHaveText('Your messages and this model go from the server to api.anthropic.com.');
  await expect(page.locator('#ai-input')).toBeFocused();
  await axe(page);

  await ask(page, 'Build a small red tower');
  await expect(page.locator('#ai-log .ai-you')).toHaveText('Build a small red tower');
  await expect(page.locator('#ai-log .ai-ai').last()).toHaveText('A red tower of two bricks.', LOAD);
  await expect(page.locator('#ai-log .ai-tool').first()).toContainText('Tool new_model: ✓ New model "Red tower"');
  await expect(page.locator('#model-name')).toHaveValue('Red tower', LOAD);
  await expect.poll(() => size(page), LOAD).toBe(2);
  await expect(page.locator('#ai-stop')).toBeHidden();
  await expect(page.locator('#ai-send')).toBeEnabled();

  // the next wish goes on in the same chat, about the model open in the app
  await ask(page, 'Put a blue brick on top');
  await expect(page.locator('#ai-log .ai-ai').last()).toHaveText('Added a blue brick on top. One brick did not fit.', LOAD);
  await expect.poll(() => size(page), LOAD).toBe(3);
  await expect(page.locator('#ai-log .ai-tool[data-ok="false"]')).toContainText('Cannot go there');
  expect(chat.seen.sends[1]).toEqual({ conversation: expect.any(String), message: 'Put a blue brick on top', profile: 'main', model: 'Red tower' });
  await axe(page);

  // compliance (Rebrickable ToS 5.4): the page sends only the message, the profile and the model's name;
  // the provider gets LDraw data and the model, no Rebrickable content, and never sees the page
  expect(Object.keys(chat.seen.sends[0]).sort()).toEqual(['conversation', 'message', 'model', 'profile']);
  expect(chat.seen.sends[0].conversation).toBe(null);
  expect(chat.provider.length).toBe(6);
  for (const body of chat.provider) {
    expect(body).not.toMatch(/rebrickable/i);
    expect(body).not.toMatch(/id-map|colors\.csv/i);
  }
  // the key never reaches the page
  for (const status of chat.seen.statuses) expect(status).not.toContain(KEY);
  expect(await page.content()).not.toContain(KEY);

  // a new chat forgets the conversation
  await page.locator('#ai-new').click();
  await expect(page.locator('#ai-log .ai-line')).toHaveCount(0);
  await expect(page.locator('#ai-status')).toHaveText('A new chat has started.');
  expect(chat.chat.size).toBe(0);
  await page.locator('#ai-close').click();
  await expect(page.locator('#ai-panel')).toBeHidden();
});

test('without live reload the model is read again when the answer is complete', async ({ page }) => {
  const server = createFakeServer({ now: () => Math.floor(Date.now() / 1000), profiles: PROFILES });
  const chat = backend(server, {
    answers: [calls(use('a', 'new_model', { name: 'Wall' })), said('Started.'), calls(use('b', 'place_part', { part: '3001', colour: 1, on_baseplate: { column: 0, row: 0 } })), said('Placed.')],
  });
  await start(page, server, chat, { liveReload: false });
  expect(await page.evaluate(() => window.studbench.live)).toBe(null);
  await action(page, 'Design with AI');
  await ask(page, 'Start a wall');
  await expect(page.locator('#model-name')).toHaveValue('Wall', LOAD);
  await ask(page, 'One blue brick');
  await expect(page.locator('#ai-log .ai-ai').last()).toHaveText('Placed.', LOAD);
  await expect.poll(() => size(page), LOAD).toBe(1);
});

test('settings: for grown-ups with the PIN, environment values read-only, the key never comes back', async ({ page }) => {
  const server = createFakeServer({ now: () => Math.floor(Date.now() / 1000), profiles: PROFILES });
  const chat = backend(server, { settings: { key: '' }, env: ['model'] });
  await start(page, server, chat, { pin: true });
  await action(page, 'Design with AI');
  // not set up yet: the settings are open, sending is not possible
  await expect(page.locator('#ai-status')).toHaveText(/not set up yet/);
  await expect(page.locator('#ai-settings')).toHaveAttribute('open', '');
  await expect(page.locator('#ai-send')).toBeDisabled();
  await expect(page.locator('#ai-env')).toBeVisible();
  await expect(page.locator('#ai-model')).toBeDisabled();
  await expect(page.locator('#ai-key')).toHaveAttribute('placeholder', 'Needed: the key of your account');
  await expect(page.locator('#ai-key-clear')).toBeDisabled();
  await expect(page.locator('#ai-note')).toContainText('Nothing from Rebrickable is sent');
  await expect(page.locator('#ai-note')).toContainText('api.anthropic.com');
  await axe(page);

  // cancelling the PIN changes nothing
  await page.locator('#ai-key').fill(KEY);
  await page.locator('#ai-save').click();
  await expect(page.locator('#pin-panel')).toBeVisible();
  await page.locator('#pin-cancel').click();
  await expect(page.locator('#ai-settings-status')).toHaveText('The settings stay as they were.');
  expect(chat.seen.settings).toEqual([]);

  // with the PIN: saved, ready, the key field empty again
  await page.locator('#ai-save').click();
  await page.locator('#pin-input').fill(PIN);
  await page.locator('#pin-ok').click();
  await expect(page.locator('#ai-settings-status')).toHaveText('Saved. The AI chat is ready.');
  expect(chat.seen.settings[0]).toEqual({ pin: PIN, body: { provider: 'anthropic', endpoint: '', key: KEY } });
  expect(chat.settings.key).toBe(KEY);
  await expect(page.locator('#ai-key')).toHaveValue('');
  await expect(page.locator('#ai-key')).toHaveAttribute('placeholder', 'A key is saved on the server; type a new one to replace it');
  await expect(page.locator('#ai-send')).toBeEnabled();
  await expect(page.locator('#ai-status')).toHaveText('');

  // another provider: an OpenAI-compatible endpoint; a bad address is refused in plain words
  await page.locator('#ai-provider').selectOption('openai');
  await expect(page.locator('#ai-endpoint')).toHaveAttribute('placeholder', "The provider's default");
  await page.locator('#ai-endpoint').fill('ftp://ollama');
  await page.locator('#ai-save').click(); // the PIN is remembered for a few minutes
  await expect(page.locator('#ai-settings-status')).toHaveText('The endpoint must be an http or https address.');
  await page.locator('#ai-endpoint').fill('http://ollama:11434/v1');
  await page.locator('#ai-key-clear').check();
  await page.locator('#ai-save').click();
  await expect(page.locator('#ai-settings-status')).toHaveText('Saved. The AI chat is ready.');
  expect(chat.settings).toMatchObject({ provider: 'openai', endpoint: 'http://ollama:11434/v1', key: '', model: 'test-model' });
  await expect(page.locator('#ai-where')).toHaveText('Your messages and this model go from the server to ollama:11434.');
  await expect(page.locator('#ai-send')).toBeEnabled();
  for (const status of chat.seen.statuses) expect(status).not.toContain(KEY);
});

test('without a model the panel says so and links the provider\'s list of models', async ({ page }) => {
  const server = createFakeServer({ now: () => Math.floor(Date.now() / 1000), profiles: PROFILES });
  const chat = backend(server, { settings: { model: '' } });
  await start(page, server, chat);
  await action(page, 'Design with AI');
  await expect(page.locator('#ai-status')).toHaveText("Set the model in the settings (see your provider's list of models).");
  await expect(page.locator('#ai-send')).toBeDisabled();
  await expect(page.locator('#ai-models')).toBeVisible();
  await expect(page.locator('#ai-models-link')).toHaveAttribute('href', 'https://platform.claude.com/docs/en/about-claude/models/overview');
  await page.locator('#ai-provider').selectOption('openai');
  await expect(page.locator('#ai-models-link')).toHaveAttribute('href', 'https://platform.openai.com/docs/models');
  await page.locator('#ai-provider').selectOption('anthropic');
  await axe(page);
  await page.locator('#ai-model').fill('test-model');
  await page.locator('#ai-save').click();
  await expect(page.locator('#ai-settings-status')).toHaveText('Saved. The AI chat is ready.');
  await expect(page.locator('#ai-status')).toHaveText('');
  await expect(page.locator('#ai-models')).toBeHidden();
  await expect(page.locator('#ai-send')).toBeEnabled();
});

test('a wrong PIN on the server side is said in plain words', async ({ page }) => {
  const server = createFakeServer({ now: () => Math.floor(Date.now() / 1000), profiles: PROFILES });
  const chat = backend(server);
  await start(page, server, chat);
  server.pin = true; // the relay wants a PIN the page does not know of
  await action(page, 'Design with AI');
  await page.locator('#ai-settings summary').click();
  await page.locator('#ai-model').fill('test-model-2');
  await page.locator('#ai-save').click();
  await expect(page.locator('#ai-settings-status')).toHaveText('That PIN is not right. Try again.');
});

test('kids profiles get no AI chat unless a grown-up allowed AI there', async ({ page, browser }) => {
  const server = createFakeServer({ now: () => Math.floor(Date.now() / 1000), profiles: PROFILES });
  await start(page, server, backend(server), { kids: true, pin: true });
  expect(await page.evaluate(() => window.studbench.profiles.kids)).toBe(true);
  await expect.poll(() => page.evaluate(() => window.studbench.aiChat?.state.ready)).toBe(true);
  await expect(page.locator('#ai-open')).toBeHidden();

  const context = await browser.newContext();
  const allowed = await context.newPage();
  await allowed.addInitScript(() => localStorage.setItem('studbench.ai.kids', 'true'));
  await start(allowed, server, backend(server), { kids: true, pin: true });
  await expect(allowed.locator('#ai-open')).toBeAttached();
  await expect.poll(() => allowed.locator('#ai-open').evaluate((b) => b.hidden)).toBe(false);
  await context.close();
});

test('switching to a kids profile hides the chat', async ({ page }) => {
  const server = createFakeServer({ now: () => Math.floor(Date.now() / 1000), profiles: PROFILES });
  await start(page, server, backend(server));
  await expect.poll(() => page.locator('#ai-open').evaluate((b) => b.hidden)).toBe(false);
  await action(page, 'Design with AI');
  await page.locator('#kids-mode').evaluate((box) => {
    box.checked = true;
    box.dispatchEvent(new Event('change'));
  });
  await expect.poll(() => page.evaluate(() => window.studbench.profiles.kids)).toBe(true);
  await expect.poll(() => page.locator('#ai-open').evaluate((b) => b.hidden)).toBe(true);
  await expect(page.locator('#ai-panel')).toBeHidden();
});

test('off by default: no chat setting, or no chat server, means no panel', async ({ page }) => {
  const server = createFakeServer({ now: () => Math.floor(Date.now() / 1000), profiles: PROFILES });
  const chat = backend(server);
  await start(page, server, chat, { on: false });
  await expect.poll(() => page.evaluate(() => window.studbench.aiChat)).toBe(null);
  await expect(page.locator('#ai-open')).toBeHidden();
  expect(chat.seen.statuses).toEqual([]);

  // ai.chat on, but api/ai-chat answers that it is not set up
  await page.unroute((url) => url.pathname.endsWith('/api/ai-chat'));
  await page.route((url) => url.pathname.endsWith('/api/ai-chat'), (route) => route.fulfill({ status: 404, json: { error: 'off', message: 'The AI chat is not set up on this server.' } }));
  await page.route('**/config.json', (route) => route.fulfill({ json: { sharedModels: true, ai: { chat: true } } }));
  await ready(page);
  await expect.poll(() => page.evaluate(() => window.studbench.aiChat)).toBe(null);
  await expect(page.locator('#ai-open')).toBeHidden();
});

test('errors, a refusal, the step limit and Stop are shown in the chat', async ({ page }) => {
  const server = createFakeServer({ now: () => Math.floor(Date.now() / 1000), profiles: PROFILES });
  let release = null;
  const chat = backend(server, {
    answers: [
      new Response(JSON.stringify({ error: { message: 'overloaded' } }), { status: 529 }),
      { content: [], stop_reason: 'refusal' },
      said('Too long', 'max_tokens'),
      () => new Promise((done) => { release = () => done(said('late')); }),
    ],
  });
  await start(page, server, chat);
  await action(page, 'Design with AI');
  await ask(page, 'one');
  await expect(page.locator('#ai-log .ai-error').last()).toHaveText('Anthropic answered 529: overloaded', LOAD);
  await ask(page, 'two');
  await expect(page.locator('#ai-log .ai-error').last()).toHaveText('The AI declined this wish. Try putting it differently.', LOAD);
  await ask(page, 'three');
  await expect(page.locator('#ai-log .ai-error').last()).toHaveText("The AI's answer was too long and was cut off.", LOAD);
  await page.locator('#ai-input').fill('   ');
  await page.locator('#ai-send').click();
  await expect(page.locator('#ai-log .ai-you')).toHaveCount(3);
  // a slow answer can be stopped
  await ask(page, 'four');
  await expect(page.locator('#ai-stop')).toBeVisible();
  await expect(page.locator('#ai-status')).toHaveText('The AI is working…');
  await expect(page.locator('#ai-panel')).toHaveAttribute('data-busy', 'true');
  await page.locator('#ai-stop').click();
  await expect(page.locator('#ai-log .ai-error').last()).toHaveText('Stopped.');
  await expect(page.locator('#ai-stop')).toBeHidden();
  await expect.poll(() => release !== null).toBe(true);
  release();
  // the server refuses a message the page lets through (a message that is too long for it)
  await page.locator('#ai-input').evaluate((el) => el.removeAttribute('maxlength'));
  await ask(page, 'x'.repeat(4100));
  await expect(page.locator('#ai-log .ai-error').last()).toHaveText('Write a message of at most 4000 characters.', LOAD);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, colorScheme: 'dark' });
  test('the panel fits a phone, works by touch and passes axe in dark mode', async ({ page }) => {
    const server = createFakeServer({ now: () => Math.floor(Date.now() / 1000), profiles: PROFILES });
    const chat = backend(server, { answers: [said('Hello! What shall we build?')] });
    await start(page, server, chat);
    await action(page, 'Design with AI');
    await page.locator('#ai-input').fill('Hi');
    await page.locator('#ai-send').tap();
    await expect(page.locator('#ai-log .ai-ai')).toHaveText('Hello! What shall we build?', LOAD);
    await page.locator('#ai-settings summary').tap();
    await guard(page, 'Design with AI on a phone');
    const small = await page.locator('#ai-panel button:visible').evaluateAll((list) => list.filter((b) => b.getBoundingClientRect().height < 44).map((b) => b.id));
    expect(small).toEqual([]);
    await axe(page);
  });
});
