// A small static server for development, the browser tests and the screenshots. The container
// uses lighttpd instead; both serve public/ and answer /health.
//   node tools/serve.js [--port 8080] [--root public]
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ldr': 'text/plain; charset=utf-8',
  '.mpd': 'text/plain; charset=utf-8',
  '.dat': 'text/plain; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

/**
 * The page's Content-Security-Policy is a <meta> tag that only allows requests to itself. For
 * Studstash by address (#97) its origin is added to connect-src, as docker/entrypoint.sh does for the
 * container. Only a plain http(s) origin is taken over, so a config value cannot add anything else.
 */
export function withStudstashOrigin(html, url) {
  const origin = /^(https?:\/\/[A-Za-z0-9.\-[\]:]+)(?:[/?#]|$)/.exec(url ?? '')?.[1];
  return origin ? html.replace("connect-src 'self' blob:", `connect-src 'self' blob: ${origin}`) : html;
}

export function startServer({ port = 8080, root = 'public', host = '127.0.0.1', studstash = '' } = {}) {
  const base = resolve(root);
  const server = createServer(async (req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (path === '/health') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      return res.end('ok\n');
    }
    let file = normalize(join(base, path));
    if (file !== base && !file.startsWith(base + sep)) {
      res.writeHead(403);
      return res.end();
    }
    try {
      if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
      let body = await readFile(file);
      if (file === join(base, 'index.html')) body = withStudstashOrigin(body.toString(), studstash);
      res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
      res.end(body);
    } catch {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not found\n');
    }
  });
  return new Promise((done) => server.listen(port, host, () => done(server)));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const arg = (name, fallback) => {
    const i = process.argv.indexOf(name);
    return i > 0 ? process.argv[i + 1] : fallback;
  };
  const port = Number(arg('--port', process.env.PORT || 8080));
  await startServer({ port, root: arg('--root', 'public'), host: arg('--host', '127.0.0.1'), studstash: arg('--studstash', process.env.STUDBENCH_STUDSTASH_URL || '') });
  console.log(`Studbench on http://127.0.0.1:${port}/`);
}
