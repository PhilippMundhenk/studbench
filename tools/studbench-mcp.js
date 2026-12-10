#!/usr/bin/env node
// The Studbench MCP server (#147): `node tools/studbench-mcp.js [--transport stdio|http] [--models DIR]
// [--library DIR] [--port N] [--config FILE]`. See docs/MCP.md.
import { run } from './mcp/main.js';

try {
  const server = await run({ argv: process.argv.slice(2) });
  const stop = async () => { await server.close(); process.exit(0); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  if (server.transport === 'stdio') process.stdin.on('end', stop);
} catch (err) {
  process.stderr.write(`studbench-mcp: ${err.message}\n`);
  process.exit(1);
}
