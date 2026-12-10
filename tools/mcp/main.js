// Start of the MCP server (#147): reads the settings (config.js), opens the models folder and the
// parts library, and serves the tools over stdio or streamable HTTP. Log lines go to stderr (stdout
// belongs to the protocol on stdio).
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { loadMcpConfig } from './config.js';
import { openWorkspace } from './workspace.js';
import { openLibrary } from './library.js';
import { createRenderer } from './render.js';
import { createMcpServer, VERSION } from './server.js';
import { startHttp } from './http.js';

/** Starts the server; gives { transport, close() } (and `port` for http). */
export async function run({ argv = [], env = process.env, log = (line) => process.stderr.write(`${line}\n`), stdio = {} } = {}) {
  const { mcp, app, warnings } = await loadMcpConfig({ argv, env });
  for (const w of warnings) log(`warning: ${w}`);
  const workspace = openWorkspace(mcp.models);
  const library = openLibrary(mcp.library);
  const renderer = mcp.render ? createRenderer({ library, appConfig: app }) : null;
  const config = { ...app, profile: mcp.profile, author: mcp.author };
  const makeServer = () => createMcpServer({ workspace, library, renderer, config });
  log(`Studbench MCP ${VERSION} (${mcp.transport}); models: ${mcp.models}; library: ${mcp.library}; rendering ${renderer ? 'on' : 'off'}`);
  if (mcp.transport === 'http') {
    const http = await startHttp({ makeServer, token: mcp.token, host: mcp.host, port: mcp.port, log });
    log(`listening on http://${mcp.host}:${http.port}/mcp`);
    return { transport: 'http', port: http.port, async close() { await http.close(); await renderer?.close(); } };
  }
  const server = makeServer();
  const transport = new StdioServerTransport(stdio.stdin, stdio.stdout);
  await server.connect(transport);
  return { transport: 'stdio', async close() { await server.close(); await renderer?.close(); } };
}
