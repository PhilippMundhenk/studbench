import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, parseConfig, safeUrl, loadConfig } from '../../public/js/config.js';

test('parseConfig merges known keys over the defaults', () => {
  const { config, warnings } = parseConfig({ studstashUrl: 'http://example.org/' });
  assert.deepEqual(config, { ...DEFAULTS, studstashUrl: 'http://example.org/' });
  assert.deepEqual(warnings, []);
});

test('parseConfig drops unknown keys and wrong types with a warning', () => {
  const { config, warnings } = parseConfig({ colour: 'red', ldrawLibraryUrl: 42 });
  assert.deepEqual(config, DEFAULTS);
  assert.equal(warnings.length, 2);
  assert.match(warnings[0], /unknown key "colour"/);
  assert.match(warnings[1], /must be a string/);
});

test('parseConfig takes the defaults for anything that is not an object', () => {
  for (const raw of [null, [], 'text', 3]) {
    const { config, warnings } = parseConfig(raw);
    assert.deepEqual(config, DEFAULTS);
    assert.equal(warnings.length, 1);
  }
  assert.deepEqual(parseConfig(undefined).warnings, []);
});

test('safeUrl keeps http and https only', () => {
  assert.equal(safeUrl(''), '');
  assert.equal(safeUrl('https://example.org/a'), 'https://example.org/a');
  assert.equal(safeUrl('http://host:8080'), 'http://host:8080/');
  assert.equal(safeUrl('javascript:alert(1)'), '');
  assert.equal(safeUrl('not a url'), '');
});

test('loadConfig reads config.json, or falls back to the defaults', async () => {
  const ok = await loadConfig(async () => ({ ok: true, json: async () => ({ studstashUrl: 'https://x.example/' }) }));
  assert.equal(ok.config.studstashUrl, 'https://x.example/');
  const missing = await loadConfig(async () => ({ ok: false }));
  assert.deepEqual(missing, { config: DEFAULTS, warnings: [] });
  const broken = await loadConfig(async () => { throw new Error('offline'); });
  assert.deepEqual(broken.config, DEFAULTS);
  assert.match(broken.warnings[0], /offline/);
});

test('the container defaults (docker/config.default.json) match the app defaults', async () => {
  const { readFile } = await import('node:fs/promises');
  const file = JSON.parse(await readFile(new URL('../../docker/config.default.json', import.meta.url), 'utf8'));
  // the MCP server's section (#147) is for tools/mcp only: the entrypoint takes it out of the page's config
  // and so is the AI chat's section (#148), read by tools/mcp/chat-config.js
  const { mcp, chat, ...app } = file;
  assert.deepEqual(app, { ...DEFAULTS });
  const { MCP_DEFAULTS } = await import('../../tools/mcp/config.js');
  for (const [key, value] of Object.entries(mcp)) assert.equal(value, MCP_DEFAULTS[key], `mcp.${key}`);
  const { CHAT_DEFAULTS } = await import('../../tools/mcp/chat-config.js');
  assert.deepEqual(chat, { ...CHAT_DEFAULTS });
});

test('kids.pin is read as text; a wrong shape is dropped with a warning and the default stays', () => {
  assert.deepEqual(parseConfig({ kids: { pin: 'set' } }).config.kids, { pin: 'set' });
  assert.deepEqual(parseConfig({ kids: {} }).config.kids, { pin: '' });
  for (const bad of [{ pin: 1234 }, 'x', null, []]) {
    const { config, warnings } = parseConfig({ kids: bad });
    assert.deepEqual(config.kids, { pin: '' });
    assert.match(warnings[0], /"kids" must be an object with a text "pin"/);
  }
  assert.deepEqual(DEFAULTS.kids, { pin: '' });
  const { config } = parseConfig({ kids: { pin: 'set' } });
  config.kids.pin = 'changed';
  assert.equal(DEFAULTS.kids.pin, '');
});

test('mode service switches off the shared folder, the Studstash link and the kids PIN', () => {
  const { config, warnings } = parseConfig({ mode: 'service', sharedModels: true, studstashUrl: 'http://x.example/', kids: { pin: '1234' } });
  assert.equal(config.mode, 'service');
  assert.equal(config.sharedModels, false);
  assert.equal(config.studstashUrl, '');
  assert.deepEqual(config.kids, { pin: '' });
  assert.deepEqual(warnings, []);
});

test('mode accepts only home and service', () => {
  assert.equal(parseConfig({ mode: 'home' }).config.mode, 'home');
  const { config, warnings } = parseConfig({ mode: 'public' });
  assert.equal(config.mode, 'home');
  assert.match(warnings[0], /"mode" must be/);
});

test('pictureWarmup takes kids, always or off (#154)', () => {
  assert.equal(DEFAULTS.pictureWarmup, 'kids');
  for (const value of ['kids', 'always', 'off']) assert.equal(parseConfig({ pictureWarmup: value }).config.pictureWarmup, value);
  const { config, warnings } = parseConfig({ pictureWarmup: 'sometimes' });
  assert.equal(config.pictureWarmup, 'kids');
  assert.match(warnings[0], /pictureWarmup/);
});

test('the ai section (#147) is checked key by key', () => {
  assert.deepEqual(parseConfig({ ai: { liveReload: true, pollSeconds: 10 } }).config.ai, { liveReload: true, kids: false, pollSeconds: 10, chat: false });
  const wrong = parseConfig({ ai: { liveReload: 'yes', kids: 1, pollSeconds: 0, colour: 3 } });
  assert.deepEqual(wrong.config.ai, DEFAULTS.ai);
  assert.equal(wrong.warnings.length, 4);
  assert.match(wrong.warnings.join(' '), /"ai.liveReload" must be true or false.*"ai.kids" must be true or false.*"ai.pollSeconds" must be a number from 1 to 300.*unknown key "ai.colour"/);
  for (const raw of [null, [], 'on']) {
    const r = parseConfig({ ai: raw });
    assert.deepEqual(r.config.ai, DEFAULTS.ai);
    assert.match(r.warnings[0], /"ai" must be an object/);
  }
  assert.equal(parseConfig({ mode: 'service', ai: { liveReload: true } }).config.ai.liveReload, false, 'the service mode has no shared folder');
  assert.equal(parseConfig({ mode: 'service', ai: { chat: true } }).config.ai.chat, false, 'no AI chat in the service mode (#148)');
  assert.equal(parseConfig({ ai: { chat: true } }).config.ai.chat, true);
});
