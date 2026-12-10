import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { INSTRUCTIONS, createMcpServer } from '../../tools/mcp/server.js';
import { openLibrary } from '../../tools/mcp/library.js';
import { openWorkspace } from '../../tools/mcp/workspace.js';

const DEMO = resolve(import.meta.dirname, '../../tools/demo-library');

async function connect({ renderer = null } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'sb-srv-'));
  const server = createMcpServer({ workspace: openWorkspace(dir), library: openLibrary(DEMO), renderer, config: { baseplate: '32x32', baseplateColour: 71 } });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '1' });
  await Promise.all([server.connect(a), client.connect(b)]);
  const call = (name, args = {}) => client.callTool({ name, arguments: args });
  const say = async (name, args) => (await call(name, args)).content[0].text;
  return { dir, client, call, say };
}

test('the tools are listed with their schemas; render only when rendering is on', async () => {
  const { client } = await connect();
  const tools = (await client.listTools()).tools;
  assert.deepEqual(tools.map((t) => t.name), ['search_parts', 'list_colours', 'list_models', 'new_model', 'open_model', 'place_part', 'move_part', 'turn_part', 'remove_part', 'describe_model', 'export']);
  const place = tools.find((t) => t.name === 'place_part');
  assert.ok(place.inputSchema.properties.on_top_of);
  assert.deepEqual(place.inputSchema.required, ['part', 'colour']);
  assert.equal(tools.find((t) => t.name === 'search_parts').annotations.readOnlyHint, true);
  assert.equal(client.getInstructions(), INSTRUCTIONS);
  const withRender = await connect({ renderer: {} });
  assert.ok((await withRender.client.listTools()).tools.some((t) => t.name === 'render'));
});

test('a model is built through the tools; errors are plain text the AI can act on', async () => {
  const { call, say, dir } = await connect();
  assert.match(await say('search_parts', { query: 'brick 2 x 4' }), /^1 part found\./);
  assert.match(await say('search_parts', { query: 'brick', limit: 2 }), /parts found, the first 2 shown/);
  assert.match(await say('search_parts', { query: 'zzz' }), /^No part found/);
  assert.match(await say('search_parts', { query: '3001' }), /^1 part found\./);
  assert.match(await say('list_colours', {}), /^12 colours/);
  assert.match(await say('list_models', {}), /^0 models in profile main/);
  const none = await call('describe_model');
  assert.equal(none.isError, true);
  assert.match(none.content[0].text, /No model is open/);
  assert.match(await say('new_model', { name: 'House' }), /New model "House" in profile main is open/);
  assert.match(await say('list_models', {}), /^1 model in profile main/);
  assert.match(await say('place_part', { part: '3001', colour: 'red', on_baseplate: { column: 0, row: 0 } }), /^Placed part 1 \(Brick 2 x 4\)\./);
  assert.match(await say('place_part', { part: '3024', colour: 1, position: { x: 200, y: -80, z: 200 } }), /floats/);
  const refused = await call('place_part', { part: '3001', colour: 4, on_baseplate: { column: 1, row: 0 } });
  assert.equal(refused.isError, true);
  assert.match(refused.content[0].text, /^Cannot go there: it overlaps part 1\./);
  assert.match(await say('place_part', { part: '3001', colour: 4, on_baseplate: { column: 1, row: 0 }, force: true }), /placed anyway/);
  assert.match(await say('remove_part', { id: 3 }), /^Removed part 3\. Now floating: part 2\./);
  assert.match(await say('move_part', { id: 2, dy: -9 }), /^Moved part 2\.\n/);
  assert.match(await say('move_part', { id: 2, dy: 1 }), /floats/);
  assert.match(await say('move_part', { id: 2, dx: 1, force: true, position: { x: 2000, y: -16, z: 0 } }), /placed anyway/);
  assert.match(await say('remove_part', { id: 1 }), /^Removed part 1\. Now floating: part 2\./);
  assert.match(await say('place_part', { part: '3001', colour: 4, on_baseplate: { column: 8, row: 8 } }), /Placed part 4/);
  assert.match(await say('turn_part', { id: 4 }), /^Turned part 4\.\n/);
  assert.match(await say('turn_part', { id: 2, force: true }), /^Turned part 2\. placed anyway/);
  assert.match(await say('describe_model'), /"House": 2 parts, floating: 2\./);
  await say('remove_part', { id: 2 });
  assert.match(await say('describe_model'), /"House": 1 part\.\n/);
  assert.match(await say('open_model', { name: 'House' }), /Opened "House" with 1 part\./);
  await say('place_part', { part: '3001', colour: 4, on_baseplate: { column: 0, row: 0 } });
  assert.match(await say('open_model', { name: 'House' }), /with 2 parts/);
  const bad = await call('place_part', { part: '3001', colour: 4, rotation: 1.5, on_baseplate: { column: 0, row: 0 } });
  assert.equal(bad.isError, true, 'the schema refuses it');
  const csv = await call('export', { format: 'csv' });
  assert.match(csv.content[0].text, /^Written to .*House-parts\.csv\.$/);
  assert.equal(csv.content[1].resource.mimeType, 'text/csv');
  assert.match(csv.content[1].resource.text, /^Part,Colour,Colour name,Quantity\n3001,4,Red,2\n$/);
  assert.ok(existsSync(join(dir, 'main', 'exports', 'House-parts.csv')));
  await say('place_part', { part: '3001', colour: 300, on_baseplate: { column: 20, row: 20 } });
  const xml = await call('export', { format: 'bricklink' });
  assert.match(xml.content[0].text, /\n1 x 3001 in LDraw colour 300: no BrickLink colour known, left out$/);
  const pdf = await call('export', { format: 'pdf' });
  assert.equal(pdf.isError, true);
  assert.match(pdf.content[0].text, /need rendering, which is off/);
  assert.equal(readFileSync(join(dir, 'main', 'House.mpd'), 'utf8').includes('3001.dat'), true);
});

test('render and the PDF go through the renderer', async () => {
  const seen = [];
  const renderer = {
    picture: async (args) => { seen.push(args); return 'UE5H'; },
    pdf: async (args) => { seen.push(args); return Buffer.from('%PDF-1.3').toString('base64'); },
  };
  const { call, dir } = await connect({ renderer });
  assert.equal((await call('render')).isError, true, 'no model open');
  await call('new_model', { name: 'House' });
  const home = await call('render');
  assert.deepEqual(home.content[0], { type: 'image', data: 'UE5H', mimeType: 'image/png' });
  assert.match(home.content[1].text, /view home/);
  assert.match((await call('render', { view: 'top', width: 320, height: 240, dark: true })).content[1].text, /view top/);
  assert.match((await call('render', { azimuth: 45 })).content[1].text, /45\/30 degrees/);
  assert.match((await call('render', { elevation: 10 })).content[1].text, /0\/10 degrees/);
  assert.deepEqual(seen[1], { name: 'House', text: seen[1].text, view: 'top', angle: null, width: 320, height: 240, dark: true });
  assert.deepEqual(seen[2].angle, { azimuth: 45, elevation: undefined });
  const pdf = await call('export', { format: 'pdf' });
  assert.match(pdf.content[0].text, /PDF instructions written to .*House\.pdf/);
  assert.equal(pdf.content[1].type, 'resource_link');
  assert.equal(pdf.content[1].mimeType, 'application/pdf');
  assert.match(pdf.content[1].uri, /^file:\/\/.*House\.pdf$/);
  assert.equal(readFileSync(join(dir, 'main', 'exports', 'House.pdf'), 'utf8'), '%PDF-1.3');
  const failing = await connect({ renderer: { picture: async () => { throw new Error('no Chromium'); } } });
  await failing.call('new_model', { name: 'X' });
  const r = await failing.call('render');
  assert.equal(r.isError, true);
  assert.equal(r.content[0].text, 'no Chromium');
});
