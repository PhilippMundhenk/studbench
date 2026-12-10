// The client half of tools/mcp-smoke.sh (#147): one MCP session over streamable HTTP against the -mcp
// container. Builds a small model, renders it (headless Chromium in the image) and exports it.
//   node tests/smoke/mcp-client.mjs <url> <token> <out dir>
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const [url, token, out] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const transport = new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { Authorization: `Bearer ${token}` } } });
const client = new Client({ name: 'studbench-smoke', version: '1' });
await client.connect(transport);
const call = async (name, args = {}) => {
  const r = await client.callTool({ name, arguments: args });
  if (r.isError) throw new Error(`${name}: ${r.content[0].text}`);
  return r;
};
const names = (await client.listTools()).tools.map((t) => t.name);
for (const want of ['search_parts', 'place_part', 'render', 'export']) if (!names.includes(want)) throw new Error(`no tool ${want}`);
await call('new_model', { name: 'Smoke house' });
await call('place_part', { part: '3001', colour: 'red', on_baseplate: { column: 14, row: 15 } });
await call('place_part', { part: '3003', colour: 'blue', on_top_of: { part: 1, column: 1, row: 0 } });
const picture = await call('render', { view: 'front', width: 320, height: 240 });
const image = picture.content.find((c) => c.type === 'image');
if (!image) throw new Error('render gave no image');
writeFileSync(join(out, 'render.png'), Buffer.from(image.data, 'base64'));
await call('export', { format: 'mpd' });
await client.close();
console.log('MCP session: model built, rendered and exported');
