import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { authorised, startHttp } from '../../tools/mcp/http.js';
import { createMcpServer } from '../../tools/mcp/server.js';
import { openLibrary } from '../../tools/mcp/library.js';
import { openWorkspace } from '../../tools/mcp/workspace.js';

const TOKEN = 'test-token-1234';
const makeServer = () => createMcpServer({ workspace: openWorkspace(mkdtempSync(join(tmpdir(), 'sb-http-'))), library: openLibrary(resolve(import.meta.dirname, '../../tools/demo-library')) });

test('authorised compares the bearer token', () => {
  assert.equal(authorised(`Bearer ${TOKEN}`, TOKEN), true);
  assert.equal(authorised(`bearer  ${TOKEN} `, TOKEN), true);
  assert.equal(authorised('Bearer wrong', TOKEN), false);
  assert.equal(authorised(undefined, TOKEN), false);
  assert.equal(authorised('Bearer x', ''), false, 'no token: nobody gets in');
});

test('HTTP does not start without a token', async () => {
  await assert.rejects(startHttp({ makeServer, token: '' }), /needs a token/);
});

test('streamable HTTP: one session per client, the token is required', async () => {
  const logs = [];
  const http = await startHttp({ makeServer, token: TOKEN, port: 0, log: (l) => logs.push(l) });
  const base = `http://127.0.0.1:${http.port}`;
  try {
    const health = await fetch(`${base}/health`);
    assert.equal(await health.text(), 'ok\n');
    assert.equal((await fetch(`${base}/other`)).status, 404);
    const noToken = await fetch(`${base}/mcp`, { method: 'POST', body: '{}' });
    assert.equal(noToken.status, 401);
    assert.match(noToken.headers.get('www-authenticate'), /Bearer/);
    const auth = { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' };
    assert.equal((await fetch(`${base}/mcp`, { method: 'PUT', headers: auth })).status, 405);
    assert.equal((await fetch(`${base}/mcp`, { method: 'GET', headers: auth })).status, 404);
    assert.equal((await fetch(`${base}/mcp`, { method: 'POST', headers: auth, body: 'not json' })).status, 400);
    assert.equal((await fetch(`${base}/mcp`, { method: 'POST', headers: auth, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) })).status, 400);
    assert.equal((await fetch(`${base}/mcp`, { method: 'POST', headers: { ...auth, 'mcp-session-id': 'gone' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) })).status, 404);
    assert.equal((await fetch(`${base}/mcp`, { method: 'POST', headers: auth, body: 'x'.repeat(1_000_001) })).status, 413);

    const clients = [];
    for (const name of ['a', 'b']) {
      const transport = new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${TOKEN}` } } });
      const client = new Client({ name, version: '1' });
      await client.connect(transport);
      clients.push({ client, transport });
    }
    assert.equal(http.sessions, 2);
    const [a, b] = clients;
    await a.client.callTool({ name: 'new_model', arguments: { name: 'A' } });
    const other = await b.client.callTool({ name: 'describe_model', arguments: {} });
    assert.equal(other.isError, true, 'each session has its own open model');
    assert.match((await a.client.callTool({ name: 'describe_model', arguments: {} })).content[0].text, /"A": 0 parts/);
    await b.transport.terminateSession();
    await b.client.close();
    for (let i = 0; i < 50 && http.sessions !== 1; i += 1) await new Promise((done) => setTimeout(done, 20));
    assert.equal(http.sessions, 1);
    assert.ok(logs.some((l) => /session .* started/.test(l)));
    assert.ok(!logs.some((l) => l.includes(TOKEN)));
    await a.client.close();
  } finally {
    await http.close();
  }
});

test('a full server refuses new sessions', async () => {
  const http = await startHttp({ makeServer, token: TOKEN, port: 0, maxSessions: 1 });
  const url = new URL(`http://127.0.0.1:${http.port}/mcp`);
  const headers = { Authorization: `Bearer ${TOKEN}` };
  try {
    const first = new Client({ name: 'a', version: '1' });
    await first.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers } }));
    const init = { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'b', version: '1' } } };
    const second = await fetch(url, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' }, body: JSON.stringify(init) });
    assert.equal(second.status, 503);
    await first.close();
  } finally {
    await http.close();
  }
});
