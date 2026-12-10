// The MCP protocol test (#147): the real server (node tools/studbench-mcp.js) over stdio with the
// SDK's client, as Claude Code or Claude Desktop starts it. It builds a small model through the tools,
// renders it in headless Chromium (the app's own scene) and exports it, PDF instructions included.
// Then the command line: HTTP without a token refuses to start, HTTP with one answers and stops on SIGTERM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const ROOT = resolve(import.meta.dirname, '../..');
const CLI = join(ROOT, 'tools/studbench-mcp.js');
const DEMO = join(ROOT, 'tools/demo-library');

test('over stdio: build, render and export a model', { timeout: 180000 }, async () => {
  const data = mkdtempSync(join(tmpdir(), 'sb-proto-'));
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [CLI, '--models', join(data, 'models'), '--library', DEMO],
    env: { ...process.env, STUDBENCH_DATA: data }, // NODE_V8_COVERAGE goes along, so c8 sees the server
    stderr: 'pipe',
  });
  let log = '';
  transport.stderr.on('data', (chunk) => { log += chunk; });
  const client = new Client({ name: 'protocol-test', version: '1' });
  await client.connect(transport);
  const call = async (name, args = {}) => {
    const r = await client.callTool({ name, arguments: args });
    assert.notEqual(r.isError, true, `${name}: ${r.content?.[0]?.text}`);
    return r;
  };
  try {
    assert.equal(client.getServerVersion().name, 'studbench');
    const names = (await client.listTools()).tools.map((t) => t.name);
    assert.ok(names.includes('render'));
    const found = await call('search_parts', { query: 'Platte 2 x 2' });
    assert.match(found.content[0].text, /"part": "3022"/);
    await call('new_model', { name: 'Tower' });
    await call('place_part', { part: '3001', colour: 'red', on_baseplate: { column: 14, row: 15 } });
    await call('place_part', { part: '3003', colour: 'yellow', on_top_of: { part: 1, column: 1 } });
    await call('place_part', { part: '3022', colour: 'blue', on_top_of: { part: 2 } });
    const described = await call('describe_model');
    assert.match(described.content[0].text, /^"Tower": 3 parts\./);

    const picture = await call('render', { view: 'front', width: 400, height: 300 });
    const image = picture.content.find((c) => c.type === 'image');
    assert.equal(image.mimeType, 'image/png');
    const png = Buffer.from(image.data, 'base64');
    assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.ok(png.length > 2000, 'a real picture');
    const angled = await call('render', { azimuth: 200, elevation: 50, dark: true });
    assert.notEqual(angled.content[0].data, image.data);

    const mpd = await call('export', { format: 'mpd' });
    assert.match(mpd.content[1].resource.text, /3022\.dat/);
    assert.match(readFileSync(join(data, 'models', 'main', 'exports', 'Tower.mpd'), 'utf8'), /0 Tower/);
    const pdf = await call('export', { format: 'pdf' });
    assert.equal(pdf.content[1].type, 'resource_link');
    assert.equal(readFileSync(join(data, 'models', 'main', 'exports', 'Tower.pdf')).subarray(0, 5).toString(), '%PDF-');
  } finally {
    await client.close();
  }
  assert.match(log, /Studbench MCP .* \(stdio\)/);
});

test('the command line: HTTP needs a token; with one it serves and stops on SIGTERM', { timeout: 60000 }, async () => {
  const data = mkdtempSync(join(tmpdir(), 'sb-cli-'));
  const env = { ...process.env, STUDBENCH_DATA: data };
  const refused = spawnSync(process.execPath, [CLI, '--transport', 'http', '--render', 'off', '--frobnicate'], { env, encoding: 'utf8' });
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /warning: unknown option --frobnicate ignored/);
  assert.match(refused.stderr, /studbench-mcp: The HTTP transport needs a token/);

  const child = spawn(process.execPath, [CLI, '--transport', 'http', '--port', '0', '--render', 'off'], { env: { ...env, STUDBENCH_MCP_TOKEN: 'cli-token' } });
  let err = '';
  const port = await new Promise((done, fail) => {
    child.stderr.on('data', (chunk) => {
      err += chunk;
      const m = /listening on http:\/\/127\.0\.0\.1:(\d+)\/mcp/.exec(err);
      if (m) done(Number(m[1]));
    });
    child.on('exit', () => fail(new Error(err)));
  });
  assert.equal(await (await fetch(`http://127.0.0.1:${port}/health`)).text(), 'ok\n');
  assert.equal((await fetch(`http://127.0.0.1:${port}/mcp`, { method: 'POST', body: '{}' })).status, 401);
  const code = await new Promise((done) => { child.on('exit', done); child.kill('SIGTERM'); });
  assert.equal(code, 0);
  assert.doesNotMatch(err, /cli-token/);
});
