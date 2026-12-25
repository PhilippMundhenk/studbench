// Streamable HTTP for the MCP server (#147), for the container: POST/GET/DELETE /mcp with
// "Authorization: Bearer <mcp.token>", one MCP session (and one open model) per client session.
// GET /health answers "ok" without a token (the image's healthcheck). Requests without the right
// token get 401; the token is compared in constant time and never logged.
import { createServer } from 'node:http';
import { randomUUID, timingSafeEqual, createHash } from 'node:crypto';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { isInitializeRequest } from '@modelcontextprotocol/sdk/types.js';

const MAX_BODY = 1_000_000;
const MAX_SESSIONS = 32;

const digest = (s) => createHash('sha256').update(String(s)).digest();
/** True when the request carries the token. */
export function authorised(header, token) {
  const m = /^Bearer\s+(.+)$/i.exec(header ?? '');
  return !!token && !!m && timingSafeEqual(digest(m[1].trim()), digest(token));
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(body));
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length; // read to the end, so the client gets the answer
    if (size <= MAX_BODY) chunks.push(chunk);
  }
  if (size > MAX_BODY) throw Object.assign(new Error('The request is too large.'), { status: 413 });
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw Object.assign(new Error('not JSON'), { status: 400 });
  }
}

/**
 * Starts the HTTP server: { server, port, close() }. `makeServer()` gives a new McpServer for each
 * session; `token` is required.
 */
export async function startHttp({ makeServer, token, host = '127.0.0.1', port = 8090, log = () => {}, maxSessions = MAX_SESSIONS, routes = null }) {
  if (!token) throw new Error('The HTTP transport needs a token: set mcp.token in config.json or STUDBENCH_MCP_TOKEN.');
  const sessions = new Map(); // id -> { transport, server }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/health' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('ok\n');
      return;
    }
    // `routes` (#148): the AI chat's /chat paths (chat-http.js), behind the same token
    const extra = routes !== null && /^\/chat(\/|$)/.test(url.pathname);
    if (url.pathname !== '/mcp' && !extra) return send(res, 404, { error: 'Not found. The MCP endpoint is /mcp.' });
    if (!authorised(req.headers.authorization, token)) {
      return send(res, 401, { error: 'A bearer token is needed (Authorization: Bearer <mcp.token>).' }, { 'WWW-Authenticate': 'Bearer realm="studbench"' });
    }
    if (extra) {
      await routes(req, res, url);
      return;
    }
    try {
      const id = req.headers['mcp-session-id'];
      const known = typeof id === 'string' ? sessions.get(id) : undefined;
      if (req.method === 'POST') {
        const body = await readBody(req);
        if (known) return await known.transport.handleRequest(req, res, body);
        if (id || !isInitializeRequest(body)) {
          return send(res, id ? 404 : 400, { jsonrpc: '2.0', error: { code: -32000, message: id ? 'Unknown session; start a new one.' : 'Start with an initialize request.' }, id: null });
        }
        if (sessions.size >= maxSessions) return send(res, 503, { jsonrpc: '2.0', error: { code: -32000, message: 'Too many sessions.' }, id: null });
        const mcp = makeServer();
        const transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: () => randomUUID(),
          onsessioninitialized: (sid) => { sessions.set(sid, { transport, server: mcp }); log(`session ${sid.slice(0, 8)} started`); },
        });
        transport.onclose = () => { if (transport.sessionId) sessions.delete(transport.sessionId); };
        await mcp.connect(transport);
        return await transport.handleRequest(req, res, body);
      }
      if (req.method === 'GET' || req.method === 'DELETE') {
        if (!known) return send(res, 404, { error: 'Unknown session.' });
        return await known.transport.handleRequest(req, res);
      }
      return send(res, 405, { error: 'Use POST, GET or DELETE.' }, { Allow: 'POST, GET, DELETE' });
    } catch (err) {
      if (!res.headersSent) send(res, err.status ?? 500, { error: err.status ? err.message : 'Internal error.' });
    }
  });
  await new Promise((done, fail) => {
    server.once('error', fail);
    server.listen(port, host, done);
  });
  return {
    server,
    port: server.address().port,
    get sessions() { return sessions.size; },
    async close() {
      for (const { transport } of sessions.values()) await transport.close().catch(() => {});
      sessions.clear();
      await new Promise((done) => server.close(done));
    },
  };
}
