// The chat's HTTP side (#148), next to /mcp on the same server and behind the same bearer token. The
// browser never talks to it directly: the app's container passes its requests on (docker/api/ai-chat,
// which also checks the grown-ups' PIN for settings), so the token and the provider's key stay on the
// servers.
//   GET  /chat/status    the settings as the page may see them (never the key)
//   POST /chat/settings  changes them: { provider, endpoint, model, key?, clearKey? }
//   POST /chat           { conversation?, message, profile, model? } -> text/event-stream of progress
//   DELETE /chat?conversation=ID  forgets a conversation
const MAX_BODY = 64_000;
const KEEPALIVE_MS = 15_000;

function json(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size <= MAX_BODY) chunks.push(chunk);
  }
  if (size > MAX_BODY) throw Object.assign(new Error('The request is too large.'), { status: 413 });
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw Object.assign(new Error('The request is not JSON.'), { status: 400 });
  }
}

/**
 * The handler for /chat paths: `chat` (chat.js), `status()` the public settings, `save(wanted)` changes
 * them and gives the new public settings. Resolves to false for other paths.
 */
export function chatRoutes({ chat, status, save, keepalive = KEEPALIVE_MS }) {
  return async function route(req, res, url) {
    if (url.pathname !== '/chat' && !url.pathname.startsWith('/chat/')) return false;
    try {
      if (url.pathname === '/chat/status' && req.method === 'GET') {
        json(res, 200, status());
        return true;
      }
      if (url.pathname === '/chat/settings' && req.method === 'POST') {
        json(res, 200, await save(await readJson(req)));
        return true;
      }
      if (url.pathname === '/chat' && req.method === 'DELETE') {
        chat.forget(url.searchParams.get('conversation'));
        json(res, 200, { ok: true });
        return true;
      }
      if (url.pathname !== '/chat' || req.method !== 'POST') {
        json(res, 404, { error: 'Not found.' });
        return true;
      }
      const body = await readJson(req);
      const stop = new AbortController();
      res.on('close', () => { if (!res.writableFinished) stop.abort(); });
      let timer = 0;
      const emit = (event) => {
        if (!res.headersSent) {
          res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
          // a comment now and then keeps proxies from closing a quiet stream while the AI thinks
          timer = setInterval(() => res.write(': still working\n\n'), keepalive);
        }
        res.write(`data: ${JSON.stringify(event)}\n\n`);
      };
      try {
        await chat.send(body, emit, stop.signal);
      } catch (err) {
        if (!res.headersSent) throw err;
        emit({ type: 'error', message: err.message });
      } finally {
        clearInterval(timer);
      }
      res.end();
      return true;
    } catch (err) {
      if (!res.headersSent) json(res, err.status ?? 500, { error: err.status ? err.message : 'Internal error.' });
      return true;
    }
  };
}
