// The AI chat (#148) with fake providers: no request leaves the machine. The real MCP tools build on
// the demo library in a temporary models folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createMcpServer } from '../../tools/mcp/server.js';
import { openLibrary } from '../../tools/mcp/library.js';
import { openWorkspace } from '../../tools/mcp/workspace.js';
import { CONVERSATION_TTL_MS, MAX_CONVERSATIONS, MAX_MESSAGE, SYSTEM, createChat } from '../../tools/mcp/chat.js';
import { ANTHROPIC_VERSION, anthropicProvider, makeProvider, openaiProvider, schemaOf, toolText } from '../../tools/mcp/chat-providers.js';
import { CHAT_DEFAULTS } from '../../tools/mcp/chat-config.js';

const DEMO = resolve(import.meta.dirname, '../../tools/demo-library');
const PNG = 'iVBORw0KGgo=';

/** A fake provider: `answers` one response body per request (or a function of the request); every request is kept. */
function fakeFetch(answers) {
  const requests = [];
  const fetchFn = async (url, init) => {
    const body = JSON.parse(init.body);
    requests.push({ url, headers: init.headers, body, raw: init.body });
    const next = answers.shift();
    const answer = typeof next === 'function' ? await next(body, init) : next;
    if (answer instanceof Response) return answer;
    return new Response(JSON.stringify(answer), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  return { fetchFn, requests };
}

const anthropicCall = (id, name, input) => ({ type: 'tool_use', id, name, input });
const said = (text, stop = 'end_turn') => ({ content: [{ type: 'thinking', thinking: '', signature: 'sig' }, { type: 'text', text }], stop_reason: stop });
const calls = (...blocks) => ({ content: blocks, stop_reason: 'tool_use' });

function setup({ settings = {}, answers = [], renderer = null, now } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'sb-chat-'));
  const workspace = openWorkspace(dir);
  const library = openLibrary(DEMO);
  const current = { ...CHAT_DEFAULTS, key: 'sk-test-secret', ...settings };
  const { fetchFn, requests } = fakeFetch(answers);
  const profiles = [];
  const chat = createChat({
    settings: () => current,
    makeServer: (profile) => {
      profiles.push(profile);
      return createMcpServer({ workspace, library, renderer, config: { baseplate: '16x16', baseplateColour: 71, profile } });
    },
    fetchFn,
    ...(now ? { now } : {}),
  });
  const events = [];
  const send = (body, signal) => chat.send({ profile: 'main', ...body }, (e) => events.push(e), signal);
  return { dir, chat, send, events, requests, current, profiles, workspace };
}

test('Anthropic: the AI builds a model through the tools; the request follows the Messages API', async () => {
  const s = setup({
    answers: [
      calls({ type: 'thinking', thinking: '', signature: 's1' }, { type: 'text', text: 'Let me build it.' }, anthropicCall('t1', 'new_model', { name: 'Red tower' })),
      calls(anthropicCall('t2', 'place_part', { part: '3001', colour: 'red', on_baseplate: { column: 2, row: 2 } }), anthropicCall('t3', 'place_part', { part: '3001', colour: 4, on_top_of: { part: 1 } })),
      said('A red tower of two bricks.'),
    ],
  });
  await s.send({ message: 'Build a small red tower' });
  const types = s.events.map((e) => e.type);
  assert.deepEqual(types, ['start', 'text', 'tool', 'result', 'model', 'changed', 'tool', 'result', 'changed', 'tool', 'result', 'changed', 'text', 'done']);
  assert.equal(s.events.find((e) => e.type === 'model').name, 'Red tower');
  assert.equal(s.events.at(-1).stop, 'done');
  assert.match(s.events[3].text, /^New model "Red tower"/);
  assert.match(readFileSync(join(s.dir, 'main', 'Red-tower.mpd'), 'utf8'), /3001\.dat/);

  const [first, second, third] = s.requests;
  assert.equal(first.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(first.headers['x-api-key'], 'sk-test-secret');
  assert.equal(first.headers['anthropic-version'], ANTHROPIC_VERSION);
  assert.equal(first.headers['anthropic-beta'], 'server-side-fallback-2026-07-01');
  assert.equal(first.body.fallbacks, 'default');
  assert.equal(first.body.model, 'claude-opus-5-5');
  assert.equal(first.body.system, SYSTEM);
  assert.equal(first.body.temperature, undefined, 'no sampling settings (API version 2026-10-21)');
  assert.ok(first.body.tools.some((t) => t.name === 'place_part' && t.input_schema.properties.on_top_of && !t.input_schema.$schema));
  assert.deepEqual(first.body.messages, [{ role: 'user', content: 'Build a small red tower' }]);
  // the assistant's answer goes back unchanged, thinking included; all results in one user message
  assert.deepEqual(second.body.messages[1].content[0], { type: 'thinking', thinking: '', signature: 's1' });
  assert.equal(second.body.messages[2].content[0].type, 'tool_result');
  assert.equal(second.body.messages[2].content[0].tool_use_id, 't1');
  assert.equal(third.body.messages[4].content.length, 2);
  assert.equal(third.body.messages[4].content[1].tool_use_id, 't3');

  // compliance (#148, Rebrickable ToS 5.4): nothing from Rebrickable in any request
  for (const r of s.requests) {
    assert.doesNotMatch(r.raw, /rebrickable/i);
    assert.doesNotMatch(r.raw, /id-map|colors\.csv/i);
  }
});

test('a conversation keeps its messages and open model; the open model of the app is opened first', async () => {
  const s = setup({
    answers: [
      calls(anthropicCall('a', 'new_model', { name: 'Car' })),
      said('Started.'),
      calls(anthropicCall('b', 'describe_model', {})),
      said('It has no parts.'),
      said('Hello again.'),
      said('Other profile.'),
    ],
  });
  await s.send({ message: 'Start a car' });
  const id = s.events[0].conversation;
  s.events.length = 0;
  await s.send({ conversation: id, message: 'Describe it', model: 'Car' });
  assert.equal(s.events[0].conversation, id);
  assert.equal(s.requests[2].body.messages.length, 5, 'the earlier messages go along');
  assert.equal(s.requests[2].body.messages[4].content, 'Describe it', 'the app shows the model that is open already: no note');
  assert.equal(s.events.find((e) => e.type === 'changed'), undefined, 'reading changes nothing');
  // a model of the app that is not in the folder: a note for the AI
  await s.send({ conversation: id, message: 'Hi', model: 'Unsaved one' });
  assert.match(s.requests[4].body.messages.at(-1).content, /^\(The app shows "Unsaved one", which is not in the shared model folder yet/);
  // another profile: a new conversation with its own server
  s.events.length = 0;
  await s.send({ conversation: id, message: 'Hi', profile: 'p1', model: 'Car' });
  assert.notEqual(s.events[0].conversation, id);
  assert.deepEqual(s.profiles, ['main', 'p1']);
  assert.match(s.requests[5].body.messages[0].content, /^\(The app shows "Car", which is not in the shared model folder yet/);
  assert.equal(s.chat.size, 2);
  s.chat.forget(id);
  s.chat.forget('unknown');
  assert.equal(s.chat.size, 1);
  await s.chat.close();
  assert.equal(s.chat.size, 0);
});

test('an open model of the app that exists is opened for the tools', async () => {
  const s = setup({ answers: [calls(anthropicCall('a', 'new_model', { name: 'House' })), said('ok'), said('It is open.')] });
  await s.send({ message: 'new' });
  await s.send({ message: 'look', model: 'House' });
  assert.match(s.requests[2].body.messages[0].content, /^\(The app shows the model "House"; it is open for the tools\.\)\n\nlook$/);
});

test('OpenAI-compatible: tool calls, tool messages, a bad argument and pictures left out', async () => {
  const fn = (id, name, args) => ({ id, type: 'function', function: { name, arguments: typeof args === 'string' ? args : JSON.stringify(args) } });
  const s = setup({
    settings: { provider: 'openai', endpoint: 'http://ollama:11434/v1', model: 'llama3.3', key: '' },
    renderer: { picture: async () => PNG, close: async () => {} },
    answers: [
      { choices: [{ message: { role: 'assistant', content: 'Building.', tool_calls: [fn('c1', 'new_model', { name: 'Box' }), fn('c2', 'place_part', '{not json'), fn('c3', 'place_part', { part: '3003', colour: 1, on_baseplate: { column: 0, row: 0 } })] }, finish_reason: 'tool_calls' }] },
      { choices: [{ message: { role: 'assistant', content: null, tool_calls: [fn('c4', 'render', { view: 'front' }), fn('c5', 'remove_part', { id: 99 }), { id: 'c6', type: 'function', function: { name: 'describe_model', arguments: {} } }] }, finish_reason: 'tool_calls' }] },
      { choices: [{ message: { role: 'assistant', content: '' }, finish_reason: 'length' }] },
    ],
  });
  await s.send({ message: 'A blue brick' });
  const [first, second, third] = s.requests;
  assert.equal(first.url, 'http://ollama:11434/v1/chat/completions');
  assert.equal(first.headers.Authorization, undefined, 'no key: no header');
  assert.deepEqual(first.body.messages[0], { role: 'system', content: SYSTEM });
  assert.ok(first.body.tools.some((t) => t.type === 'function' && t.function.name === 'render'));
  const tools = second.body.messages.filter((m) => m.role === 'tool');
  assert.deepEqual(tools.map((m) => m.tool_call_id), ['c1', 'c2', 'c3']);
  assert.match(tools[1].content, /^Error: The arguments were not valid JSON/);
  assert.match(tools[2].content, /^Placed part 1/);
  const later = third.body.messages.filter((m) => m.role === 'tool').slice(3);
  assert.match(later[0].content, /The picture is left out/);
  assert.match(later[1].content, /^Error: /);
  assert.match(later[2].content, /^"Box": 1 part/);
  assert.equal(s.events.filter((e) => e.type === 'result' && !e.ok).length, 2);
  assert.deepEqual(s.events.at(-1), { type: 'done', stop: 'length' });
  assert.ok(s.events.some((e) => e.type === 'text' && e.text === 'Building.'));
});

test('Anthropic: pictures go back as image blocks; errors are marked', async () => {
  const s = setup({
    renderer: { picture: async () => PNG, close: async () => {} },
    settings: { endpoint: 'http://proxy.local:8080', model: 'claude-other' },
    answers: [calls(anthropicCall('a', 'new_model', { name: 'Pic' })), calls(anthropicCall('b', 'render', {}), anthropicCall('c', 'remove_part', { id: 5 })), said('Looks good.', 'max_tokens')],
  });
  await s.send({ message: 'Show me' });
  assert.equal(s.requests[0].url, 'http://proxy.local:8080/v1/messages');
  assert.equal(s.requests[0].headers['anthropic-beta'], undefined, 'the fallback only on Anthropic\'s own API');
  assert.equal(s.requests[0].body.fallbacks, undefined);
  const results = s.requests[2].body.messages[4].content;
  assert.deepEqual(results[0].content[1], { type: 'image', source: { type: 'base64', media_type: 'image/png', data: PNG } });
  assert.equal(results[0].is_error, undefined);
  assert.equal(results[1].is_error, true);
  assert.deepEqual(s.events.at(-1), { type: 'done', stop: 'length' });
});

test('a refusal, the step limit and a stop end the answer', async () => {
  const refused = setup({ answers: [{ content: [], stop_reason: 'refusal' }] });
  await refused.send({ message: 'x' });
  assert.deepEqual(refused.events.at(-1), { type: 'done', stop: 'refusal' });

  const looping = setup({ settings: { maxSteps: 2 }, answers: [calls(anthropicCall('a', 'list_colours', {})), calls(anthropicCall('b', 'list_colours', {}))] });
  await looping.send({ message: 'x' });
  assert.deepEqual(looping.events.at(-1), { type: 'done', stop: 'steps' });

  const stop = new AbortController();
  const stopped = setup({ answers: [() => { stop.abort(); return calls(anthropicCall('a', 'list_colours', {})); }] });
  await assert.rejects(stopped.send({ message: 'x' }, stop.signal), /Stopped/);

  // a tool_use answer without calls ends like a normal answer
  const empty = setup({ answers: [{ content: [{ type: 'text', text: 'hm' }], stop_reason: 'tool_use' }] });
  await empty.send({ message: 'x' });
  assert.deepEqual(empty.events.at(-1), { type: 'done', stop: 'tools' });
});

test('provider errors are plain words without the key; the conversation stays as before', async () => {
  const s = setup({
    answers: [
      new Response(JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }), { status: 401 }),
      new Response('<html>bad gateway</html>', { status: 502 }),
      new Response('not json', { status: 200 }),
      () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } }); },
      new Response(JSON.stringify({ error: 'model not found' }), { status: 404 }),
      said('Fine now.'),
    ],
  });
  await assert.rejects(s.send({ message: 'a' }), /^Error: Anthropic answered 401: invalid x-api-key$/);
  const id = s.events[0].conversation;
  await assert.rejects(s.send({ conversation: id, message: 'b' }), /^Error: Anthropic answered 502\.$/);
  await assert.rejects(s.send({ conversation: id, message: 'c' }), /did not answer with JSON/);
  await assert.rejects(s.send({ conversation: id, message: 'd' }), /could not be reached \(ECONNREFUSED\)/);
  await assert.rejects(s.send({ conversation: id, message: 'e' }), /answered 404: model not found/);
  await s.send({ conversation: id, message: 'f' });
  assert.deepEqual(s.requests.at(-1).body.messages, [{ role: 'user', content: 'f' }], 'failed messages are not kept');
  for (const r of s.requests) assert.equal(r.raw.includes('sk-test-secret'), false, 'the key is only a header');
});

test('messages are checked; a busy conversation refuses a second message; not set up refuses', async () => {
  const s = setup({ answers: [async () => { await new Promise((done) => setTimeout(done, 50)); return said('slow'); }] });
  await assert.rejects(s.send({ message: '  ' }), (err) => err.status === 400);
  await assert.rejects(s.send({ message: 'x'.repeat(MAX_MESSAGE + 1) }), (err) => err.status === 400);
  await assert.rejects(s.send({ message: 'x', profile: '../etc' }), /profile is not valid/);
  await assert.rejects(s.send({ message: 'x', profile: 5 }), /profile is not valid/);
  const first = s.send({ message: 'one' });
  await new Promise((done) => setTimeout(done, 10));
  const id = s.events[0].conversation;
  await assert.rejects(s.send({ conversation: id, message: 'two' }), (err) => err.status === 409);
  s.chat.forget(id); // busy: kept
  assert.equal(s.chat.size, 1);
  await first;

  const off = setup({ settings: { key: '' } });
  await assert.rejects(off.send({ message: 'x' }), (err) => err.status === 409 && /not set up/.test(err.message));
});

test('old conversations are closed; at most MAX_CONVERSATIONS at once', async () => {
  let clock = 0;
  const answers = [];
  for (let i = 0; i < MAX_CONVERSATIONS + 3; i += 1) answers.push(said(`n${i}`));
  const s = setup({ now: () => clock, answers });
  await s.send({ message: 'first' });
  clock += CONVERSATION_TTL_MS + 1;
  await s.send({ message: 'second' }); // the first one is too old
  assert.equal(s.chat.size, 1);
  for (let i = 0; i < MAX_CONVERSATIONS; i += 1) {
    clock += 1;
    await s.send({ message: `more ${i}` });
  }
  assert.equal(s.chat.size, MAX_CONVERSATIONS, 'the oldest idle one made room');
});

test('when every conversation is busy a new one is refused', async () => {
  const release = [];
  const answers = [];
  for (let i = 0; i < MAX_CONVERSATIONS; i += 1) answers.push(() => new Promise((done) => release.push(() => done(said('ok')))));
  const s = setup({ answers });
  const running = [];
  for (let i = 0; i < MAX_CONVERSATIONS; i += 1) running.push(s.send({ message: `m${i}` }));
  for (let i = 0; i < 50 && release.length < MAX_CONVERSATIONS; i += 1) await new Promise((done) => setTimeout(done, 5));
  await assert.rejects(s.send({ message: 'one more' }), (err) => err.status === 503);
  for (const r of release) r();
  await Promise.all(running);
});

test('the providers on their own: schemas, texts and the choice', () => {
  assert.deepEqual(schemaOf({}), { type: 'object', properties: {} });
  assert.deepEqual(schemaOf({ inputSchema: { $schema: 'x', type: 'object', properties: { a: { type: 'string' } }, required: ['a'] } }), { type: 'object', properties: { a: { type: 'string' } }, required: ['a'] });
  assert.equal(toolText({ content: [{ type: 'text', text: 'a' }, { type: 'resource', resource: { uri: 'u', text: 'body' } }, { type: 'resource', resource: { uri: 'u2' } }, { type: 'resource_link', name: 'f.pdf', uri: 'file:///f.pdf' }, { type: 'image' }] }), 'a\nu:\nbody\nu2\nFile: f.pdf (file:///f.pdf)');
  assert.equal(toolText({}), '');
  assert.match(toolText({ content: [{ type: 'text', text: 'x'.repeat(30000) }] }), /\[shortened\]$/);
  assert.equal(makeProvider({ provider: 'openai', endpoint: 'http://x/v1/chat/completions', model: 'm', key: 'k' }).name, 'The AI endpoint');
  assert.equal(makeProvider({ provider: 'anthropic', endpoint: 'https://api.anthropic.com/v1/messages', model: 'm', key: 'k' }).name, 'Anthropic');
  const a = anthropicProvider({ endpoint: 'https://api.anthropic.com', model: 'm', key: 'k' });
  assert.deepEqual(a.tools([{ name: 'x' }]), [{ name: 'x', description: '', input_schema: { type: 'object', properties: {} } }]);
  assert.deepEqual(a.results([{ call: { id: '1' }, error: 'bad' }]), [{ role: 'user', content: [{ type: 'tool_result', tool_use_id: '1', content: [{ type: 'text', text: 'bad' }], is_error: true }] }]);
  assert.deepEqual(a.results([{ call: { id: '2' }, result: { content: [] } }])[0].content[0].content, [{ type: 'text', text: 'Done.' }]);
  const o = openaiProvider({ endpoint: 'http://x/v1', model: 'm', key: '' });
  assert.deepEqual(o.tools([{ name: 'x' }]), [{ type: 'function', function: { name: 'x', description: '', parameters: { type: 'object', properties: {} } } }]);
  assert.deepEqual(o.results([{ call: { id: '1' }, result: { content: [] } }]), [{ role: 'tool', tool_call_id: '1', content: 'Done.' }]);
});

test('OpenAI-compatible: an empty answer, a key and a missing choice', async () => {
  const { fetchFn, requests } = fakeFetch([{ choices: [] }, { choices: [{ message: { role: 'assistant', content: 'hi', tool_calls: [{ id: 'x', function: { name: 'n' } }] } }] }]);
  const o = openaiProvider({ endpoint: 'http://x/v1', model: 'm', key: 'k1', fetchFn });
  const empty = await o.step({ system: 's', messages: [], tools: [] });
  assert.deepEqual(empty, { keep: { role: 'assistant', content: '' }, texts: [], calls: [], stop: 'done' });
  assert.equal(requests[0].headers.Authorization, 'Bearer k1');
  const one = await o.step({ system: 's', messages: [], tools: [] });
  assert.deepEqual(one.calls, [{ id: 'x', name: 'n', input: {} }]);
  assert.equal(one.stop, 'tools');
});
