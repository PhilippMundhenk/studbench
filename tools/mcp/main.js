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
import { applyChange, chatSettings, effective, publicView, saveChatSection } from './chat-config.js';
import { createChat } from './chat.js';
import { chatRoutes } from './chat-http.js';

/** Starts the server; gives { transport, close() } (and `port` for http). */
export async function run({ argv = [], env = process.env, log = (line) => process.stderr.write(`${line}\n`), stdio = {}, fetchFn = globalThis.fetch } = {}) {
  const { mcp, app, file, raw, warnings } = await loadMcpConfig({ argv, env });
  for (const w of warnings) log(`warning: ${w}`);
  const workspace = openWorkspace(mcp.models);
  const library = openLibrary(mcp.library);
  const renderer = mcp.render ? createRenderer({ library, appConfig: app }) : null;
  const config = { ...app, profile: mcp.profile, author: mcp.author };
  const makeServer = () => createMcpServer({ workspace, library, renderer, config });
  log(`Studbench MCP ${VERSION} (${mcp.transport}); models: ${mcp.models}; library: ${mcp.library}; rendering ${renderer ? 'on' : 'off'}`);
  if (mcp.transport === 'http') {
    const { chat, routes } = startChat({ raw, env, file, log, fetchFn, makeServer: (profile) => createMcpServer({ workspace, library, renderer, config: { ...config, profile } }) });
    const http = await startHttp({ makeServer, token: mcp.token, host: mcp.host, port: mcp.port, log, routes });
    log(`listening on http://${mcp.host}:${http.port}/mcp`);
    return { transport: 'http', port: http.port, async close() { await chat.close(); await http.close(); await renderer?.close(); } };
  }
  const server = makeServer();
  const transport = new StdioServerTransport(stdio.stdin, stdio.stdout);
  await server.connect(transport);
  return { transport: 'stdio', async close() { await server.close(); await renderer?.close(); } };
}

/**
 * The AI chat (#148) for the HTTP transport: its settings (the `chat` section of config.json and
 * STUDBENCH_CHAT_*), the chat and its /chat routes. The key is never logged.
 */
export function startChat({ raw, env, file, log, fetchFn, makeServer }) {
  const loaded = chatSettings(raw, env);
  for (const w of loaded.warnings) log(`warning: ${w}`);
  let current = loaded.settings;
  const describe = () => {
    const e = effective(current);
    return e.ready ? `ready (${e.provider}, ${e.model}, ${new URL(e.endpoint).host})` : 'not set up';
  };
  log(`AI chat: ${describe()}`);
  const chat = createChat({ settings: () => current, makeServer, fetchFn });
  const routes = chatRoutes({
    chat,
    status: () => publicView(current, loaded.env),
    async save(wanted) {
      let next;
      try {
        next = applyChange(current, loaded.env, wanted);
      } catch (err) {
        throw Object.assign(err, { status: 400 });
      }
      await saveChatSection(file, next.section);
      current = next.settings;
      log(`AI chat settings changed: ${describe()}`);
      return publicView(current, loaded.env);
    },
  });
  return { chat, routes };
}
