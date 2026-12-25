import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CHAT_DEFAULTS, applyChange, chatSettings, cleanEndpoint, effective, publicView, saveChatSection } from '../../tools/mcp/chat-config.js';

test('the chat is off by default: no key, not ready', () => {
  const { settings, env, warnings } = chatSettings({}, {});
  assert.deepEqual(settings, CHAT_DEFAULTS);
  assert.deepEqual(env, []);
  assert.deepEqual(warnings, []);
  assert.equal(effective(settings).ready, false);
  assert.deepEqual(chatSettings(undefined, {}).settings, CHAT_DEFAULTS);
  assert.deepEqual(chatSettings({ chat: [1] }, {}).settings, CHAT_DEFAULTS);
});

test('config.json, then the environment; wrong values are warned about', () => {
  const raw = { chat: { server: 'http://mcp:8090', provider: 'openai', endpoint: 'http://ollama:11434/v1/', model: 'test-model', key: '', maxSteps: 10, colour: 1 } };
  const a = chatSettings(raw, {});
  assert.deepEqual(a.settings, { server: 'http://mcp:8090', provider: 'openai', endpoint: 'http://ollama:11434/v1', model: 'test-model', key: '', maxSteps: 10 });
  assert.deepEqual(a.warnings, ['config.json: unknown key "chat.colour" ignored']);
  assert.equal(effective(a.settings).ready, true, 'an OpenAI-compatible endpoint needs no key');

  const b = chatSettings({ chat: { provider: 'other', endpoint: 'ftp://x', maxSteps: 0, model: 5 } }, { STUDBENCH_CHAT_PROVIDER: 'anthropic', STUDBENCH_CHAT_KEY: 'k', STUDBENCH_CHAT_MAX_STEPS: '7', STUDBENCH_CHAT_MODEL: 'x'.repeat(501), STUDBENCH_CHAT_ENDPOINT: 'http://u:p@host' });
  assert.equal(b.warnings.length, 6);
  assert.match(b.warnings.join(' '), /chat\.provider: The provider must be/);
  assert.match(b.warnings.join(' '), /chat\.endpoint: The endpoint must be an http or https address/);
  assert.match(b.warnings.join(' '), /maxSteps must be a whole number/);
  assert.match(b.warnings.join(' '), /STUDBENCH_CHAT_MODEL: "model" must be a text/);
  assert.match(b.warnings.join(' '), /STUDBENCH_CHAT_ENDPOINT: Put the key into the key field/);
  assert.deepEqual(b.env, ['provider', 'key', 'maxSteps']);
  assert.equal(b.settings.maxSteps, 7);
  const e = effective(b.settings);
  assert.deepEqual(e, { provider: 'anthropic', endpoint: 'https://api.anthropic.com', model: '', key: 'k', maxSteps: 7, ready: false }, 'no model is named: without one the chat is not ready');
  assert.equal(effective({ ...b.settings, model: 'env-model' }).ready, true);
});

test('the page sees no key', () => {
  const view = publicView({ ...CHAT_DEFAULTS, key: 'secret', model: 'test-model' }, ['key']);
  assert.equal(JSON.stringify(view).includes('secret'), false);
  assert.deepEqual(view, {
    ready: true, provider: 'anthropic', endpoint: '', model: 'test-model', defaults: { endpoint: 'https://api.anthropic.com' },
    models: { anthropic: 'https://platform.claude.com/docs/en/about-claude/models/overview', openai: 'https://platform.openai.com/docs/models' },
    keySet: true, keyNeeded: true, host: 'api.anthropic.com', env: ['key'],
  });
  assert.equal(publicView({ ...CHAT_DEFAULTS, key: 'secret' }, []).ready, false, 'a key but no model');
  const openai = publicView({ ...CHAT_DEFAULTS, provider: 'openai', endpoint: 'http://ollama:11434/v1' }, []);
  assert.equal(openai.ready, false, 'no model named');
  assert.equal(openai.host, 'ollama:11434');
  assert.equal(openai.keyNeeded, false);
});

test('changes from the page: checked, the key only when typed, the environment wins', () => {
  const current = { ...CHAT_DEFAULTS, key: 'old' };
  const a = applyChange(current, [], { provider: 'openai', endpoint: 'http://o:1/v1', model: 'm', key: '' });
  assert.deepEqual(a.section, { provider: 'openai', endpoint: 'http://o:1/v1', model: 'm' });
  assert.equal(a.settings.key, 'old');
  assert.deepEqual(applyChange(current, [], { key: 'new' }).section, { key: 'new' });
  assert.deepEqual(applyChange(current, [], { clearKey: true }).section, { key: '' });
  assert.deepEqual(applyChange(current, ['provider'], { provider: 'anthropic', model: '' }).section, {}, 'the same value is no change');
  assert.throws(() => applyChange(current, ['provider'], { provider: 'openai' }), /set by the server's environment/);
  assert.throws(() => applyChange(current, [], null), /not valid/);
  assert.throws(() => applyChange(current, [], { provider: 'x' }), /provider must be/);
  assert.throws(() => applyChange(current, [], { endpoint: 'javascript:alert(1)' }), /http or https/);
  assert.throws(() => applyChange(current, [], { model: 3 }), /must be a text/);
  assert.equal(cleanEndpoint(''), '');
  assert.equal(cleanEndpoint(undefined), '');
  assert.equal(cleanEndpoint(' https://api.example/v1/ '), 'https://api.example/v1');
  assert.throws(() => cleanEndpoint('not a url'));
});

test('saving writes the chat section into config.json and keeps the rest', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sb-chatcfg-'));
  const file = join(dir, 'config.json');
  writeFileSync(file, JSON.stringify({ mode: 'home', mcp: { token: 't' }, chat: { server: 'http://mcp:8090', model: 'a' } }));
  await saveChatSection(file, { model: 'b', key: 'k' });
  const saved = JSON.parse(readFileSync(file, 'utf8'));
  assert.deepEqual(saved, { mode: 'home', mcp: { token: 't' }, chat: { server: 'http://mcp:8090', model: 'b', key: 'k' } });
  assert.equal(statSync(file).mode & 0o777, 0o600, 'the file holds a key now');
  const fresh = join(dir, 'new.json');
  await saveChatSection(fresh, { model: 'c' });
  assert.deepEqual(JSON.parse(readFileSync(fresh, 'utf8')), { chat: { model: 'c' } });
  writeFileSync(join(dir, 'broken.json'), '{');
  await assert.rejects(saveChatSection(join(dir, 'broken.json'), { model: 'd' }), /could not be read/);
});
