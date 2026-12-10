import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MCP_DEFAULTS, loadMcpConfig } from '../../tools/mcp/config.js';

const files = (map) => async (file) => {
  if (!(file in map)) throw Object.assign(new Error('missing'), { code: 'ENOENT' });
  if (map[file] instanceof Error) throw map[file];
  return map[file];
};

test('without config.json the defaults apply, below STUDBENCH_DATA', async () => {
  const r = await loadMcpConfig({ env: { STUDBENCH_DATA: '/srv/sb' }, read: files({}) });
  assert.deepEqual(r.mcp, { ...MCP_DEFAULTS, models: '/srv/sb/models', library: '/srv/sb/ldraw' });
  assert.deepEqual(r.app, { baseplate: '32x32', baseplateColour: 71 });
  assert.equal(r.file, '/srv/sb/config.json');
  assert.deepEqual(r.warnings, []);
  assert.equal((await loadMcpConfig({ env: {}, read: files({}) })).data, '/data');
});

test('config.json, then the environment, then the command line', async () => {
  const read = files({ '/d/config.json': JSON.stringify({ baseplate: '16x16', baseplateColour: 1, mcp: { port: 9000, token: 'file', profile: 'p1', render: false, colour: 1, author: 5 } }) });
  const env = { STUDBENCH_DATA: '/d', STUDBENCH_MCP_TOKEN: 'env', STUDBENCH_MCP_PORT: '9100', STUDBENCH_MCP_RENDER: 'on', STUDBENCH_MCP_HOST: '0.0.0.0', STUDBENCH_MCP_PROFILE: 'x y' };
  const r = await loadMcpConfig({ argv: ['--port=9200', '--transport', 'http', '--models', '/m', '--bogus', '--library=/l'], env, read });
  assert.equal(r.mcp.token, 'env');
  assert.equal(r.mcp.port, 9200);
  assert.equal(r.mcp.render, true);
  assert.equal(r.mcp.host, '0.0.0.0');
  assert.equal(r.mcp.transport, 'http');
  assert.equal(r.mcp.models, '/m');
  assert.equal(r.mcp.library, '/l');
  assert.equal(r.mcp.profile, 'x y', 'checked when it is used');
  assert.deepEqual(r.app, { baseplate: '16x16', baseplateColour: 1 });
  assert.deepEqual(r.warnings, ['unknown option --bogus ignored', 'config.json: unknown key "mcp.colour" ignored', 'config.json mcp: "author" must be a string; ignored']);
});

test('wrong values are ignored with a warning; the environment sets the baseplate too', async () => {
  const read = files({ '/c.json': '[1]', '/bad.json': new Error('EACCES'), '/ok.json': '{"mcp": 3}' });
  const r = await loadMcpConfig({ argv: ['--config', '/c.json', '--transport', 'pigeon', '--port', 'x'], env: { STUDBENCH_MCP_RENDER: 'maybe', STUDBENCH_BASEPLATE: 'none', STUDBENCH_BASEPLATE_COLOUR: '2' }, read });
  assert.equal(r.mcp.transport, 'stdio');
  assert.equal(r.mcp.port, 8090);
  assert.equal(r.mcp.render, true);
  assert.deepEqual(r.app, { baseplate: 'none', baseplateColour: 2 });
  assert.equal(r.warnings.length, 4);
  assert.match(r.warnings[0], /not a JSON object/);
  const bad = await loadMcpConfig({ env: { STUDBENCH_CONFIG: '/bad.json' }, read });
  assert.match(bad.warnings[0], /could not be read/);
  const ok = await loadMcpConfig({ env: { STUDBENCH_CONFIG: '/ok.json', STUDBENCH_MCP_RENDER: 'off' }, read });
  assert.equal(ok.mcp.render, false);
  assert.deepEqual(ok.warnings, []);
});
