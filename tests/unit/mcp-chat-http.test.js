// The chat's HTTP side (#148): /chat next to /mcp behind the same token, with a fake provider.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { startHttp } from '../../tools/mcp/http.js';
import { startChat } from '../../tools/mcp/main.js';
import { chatRoutes } from '../../tools/mcp/chat-http.js';
import { createMcpServer } from '../../tools/mcp/server.js';
import { openLibrary } from '../../tools/mcp/library.js';
import { openWorkspace } from '../../tools/mcp/workspace.js';

const TOKEN = 'chat-http-token';
const DEMO = resolve(import.meta.dirname, '../../tools/demo-library');

async function start({ chat = {}, env = {}, answers = [] } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'sb-chathttp-'));
  const file = join(dir, 'config.json');
  writeFileSync(file, JSON.stringify({ mcp: { token: TOKEN }, chat }));
  const workspace = openWorkspace(join(dir, 'models'));
  const library = openLibrary(DEMO);
  const requests = [];
  const fetchFn = async (url, init) => {
    requests.push(JSON.parse(init.body));
    const next = answers.shift();
    const body = typeof next === 'function' ? await next(init) : next;
    return new Response(JSON.stringify(body), { status: 200 });
  };
  const logs = [];
  const makeServer = (profile = 'main') => createMcpServer({ workspace, library, config: { baseplate: '16x16', baseplateColour: 71, profile } });
  const { chat: c, routes } = startChat({ raw: JSON.parse(readFileSync(file, 'utf8')), env, file, log: (l) => logs.push(l), fetchFn, makeServer });
  const http = await startHttp({ makeServer, token: TOKEN, port: 0, routes });
  const base = `http://127.0.0.1:${http.port}`;
  const auth = { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' };
  return { dir, file, base, auth, logs, requests, http, chat: c, async close() { await c.close(); await http.close(); } };
}

const events = (text) => text.split('\n\n').filter((b) => b.startsWith('data: ')).map((b) => JSON.parse(b.slice(6)));

test('status and settings: behind the token, no key out, saved into config.json', async () => {
  const s = await start({ chat: { server: 'http://mcp:8090', key: 'file-key' }, env: { STUDBENCH_CHAT_MODEL: 'env-model' } });
  try {
    assert.match(s.logs.join('\n'), /AI chat: ready \(anthropic, env-model, api\.anthropic\.com\)/);
    assert.equal((await fetch(`${s.base}/chat/status`)).status, 401);
    assert.equal((await fetch(`${s.base}/chatter`, { headers: s.auth })).status, 404);
    const status = await (await fetch(`${s.base}/chat/status`, { headers: s.auth })).json();
    assert.equal(status.ready, true);
    assert.deepEqual(status.env, ['model']);
    assert.equal(JSON.stringify(status).includes('file-key'), false);

    const save = (body) => fetch(`${s.base}/chat/settings`, { method: 'POST', headers: s.auth, body: typeof body === 'string' ? body : JSON.stringify(body) });
    const ok = await save({ provider: 'openai', endpoint: 'http://ollama:11434/v1', key: 'new-key' });
    assert.equal(ok.status, 200);
    const after = await ok.json();
    assert.equal(after.provider, 'openai');
    assert.equal(after.keySet, true);
    const file = JSON.parse(readFileSync(s.file, 'utf8'));
    assert.deepEqual(file.chat, { server: 'http://mcp:8090', key: 'new-key', provider: 'openai', endpoint: 'http://ollama:11434/v1' });
    assert.deepEqual(file.mcp, { token: TOKEN });
    assert.match(s.logs.at(-1), /AI chat settings changed: ready \(openai, env-model, ollama:11434\)/);
    assert.equal(s.logs.join('\n').includes('new-key'), false, 'the key is never logged');

    const env = await save({ model: 'other' });
    assert.equal(env.status, 400);
    assert.match((await env.json()).error, /set by the server's environment/);
    assert.equal((await save('{')).status, 400);
    assert.equal((await save('x'.repeat(70000))).status, 413);
    assert.equal((await fetch(`${s.base}/chat/settings`, { headers: s.auth })).status, 404);
  } finally {
    await s.close();
  }
});

test('a message streams its progress; errors before the stream are JSON, during it an event', async () => {
  const s = await start({
    chat: { key: 'k', model: 'test-model' },
    answers: [
      { content: [{ type: 'tool_use', id: 't', name: 'new_model', input: { name: 'Web' } }], stop_reason: 'tool_use' },
      { content: [{ type: 'text', text: 'Started a model.' }], stop_reason: 'end_turn' },
      () => { throw new Error('boom'); },
    ],
  });
  try {
    const send = (body) => fetch(`${s.base}/chat`, { method: 'POST', headers: s.auth, body: JSON.stringify(body) });
    const res = await send({ message: 'Start a model', profile: 'main' });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /^text\/event-stream/);
    const list = events(await res.text());
    assert.deepEqual(list.map((e) => e.type), ['start', 'tool', 'result', 'model', 'changed', 'text', 'done']);
    const id = list[0].conversation;

    const failed = events(await (await send({ conversation: id, message: 'again' })).text());
    assert.deepEqual(failed.at(-1), { type: 'error', message: 'Anthropic could not be reached (Error).' });

    const empty = await send({ message: '' });
    assert.equal(empty.status, 400);
    assert.match((await empty.json()).error, /Write a message/);
    assert.equal((await fetch(`${s.base}/chat`, { method: 'PUT', headers: s.auth })).status, 404);
    const forget = await fetch(`${s.base}/chat?conversation=${id}`, { method: 'DELETE', headers: s.auth });
    assert.deepEqual(await forget.json(), { ok: true });
    assert.equal(s.chat.size, 0);
  } finally {
    await s.close();
  }
});

test('the stream keeps the connection alive and stops when the browser goes', async () => {
  let aborted = null;
  const chat = {
    async send(body, emit, signal) {
      emit({ type: 'start', conversation: 'c' });
      await new Promise((done) => {
        signal.addEventListener('abort', () => { aborted = true; done(); });
        setTimeout(done, 400);
      });
    },
    forget() {},
  };
  const routes = chatRoutes({ chat, status: () => ({}), save: async () => ({}), keepalive: 20 });
  assert.equal(await routes({ method: 'GET' }, {}, new URL('http://x/mcp')), false);
  const http = await startHttp({ makeServer: () => null, token: TOKEN, port: 0, routes });
  try {
    const stop = new AbortController();
    const res = await fetch(`http://127.0.0.1:${http.port}/chat`, { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}` }, body: '{}', signal: stop.signal });
    const reader = res.body.getReader();
    let text = '';
    while (!text.includes(': still working')) text += new TextDecoder().decode((await reader.read()).value);
    stop.abort();
    for (let i = 0; i < 40 && aborted === null; i += 1) await new Promise((done) => setTimeout(done, 10));
    assert.equal(aborted, true);
  } finally {
    await http.close();
  }
});

test('an internal error before the stream is a plain 500', async () => {
  const routes = chatRoutes({ chat: { send: async () => { throw new Error('secret detail'); } }, status: () => ({}), save: async () => ({}) });
  const http = await startHttp({ makeServer: () => null, token: TOKEN, port: 0, routes });
  try {
    const res = await fetch(`http://127.0.0.1:${http.port}/chat`, { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}` }, body: '{}' });
    assert.equal(res.status, 500);
    assert.deepEqual(await res.json(), { error: 'Internal error.' });
  } finally {
    await http.close();
  }
});
