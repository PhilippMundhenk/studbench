// A simulated Studstash for the browser tests (#97): the two endpoints Studbench uses, with the
// CORS headers, the preflight and the refusals of the real one (Studstash ADR 0008).
//   node tests/helpers/studstash-sim.js --port 8124
// GET  /parts-export.php?format=json[&tag=]  the owned parts as JSON
// POST /parts-api.php?action=moc_import      a multipart MOC import, needs the token
// GET  /model-api.php?action=file&id=&n=      a set's model file as it was imported (#146, Studstash #203)
// POST /__setup {origins, token, parts, tagParts, mode, models: {"<id> <n>": {text, name}}}  configures it ("error" = HTTP 500 with CORS headers); a refusal has no CORS headers, as in Studstash, so a browser sees no answer
// GET  /__imports                             what was imported: [{name, source, fileName, csv, token}]
import { createServer } from 'node:http';

const state = { origins: [], token: '', parts: [], tagParts: {}, mode: '', imports: [], models: {} };

const json = (res, status, data, headers = {}) => {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(data));
};

const cors = (origin, methods) => (state.origins.includes(origin) ? {
  'Access-Control-Allow-Origin': origin,
  'Access-Control-Allow-Methods': `${methods}, OPTIONS`,
  'Access-Control-Allow-Headers': 'Content-Type, X-Studstash, X-Studstash-Token',
  Vary: 'Origin',
} : null);

const denied = (res) => json(res, 403, { ok: false, kind: 'origin_denied', error: 'This address is not allowed' });

/** The text parts of a multipart body: name -> { value, fileName }. */
export function parseMultipart(contentType, buffer) {
  const boundary = /boundary=(?:"([^"]+)"|([^;]+))/.exec(contentType ?? '');
  const fields = {};
  if (!boundary) return fields;
  const marker = `--${boundary[1] ?? boundary[2]}`;
  for (const part of buffer.toString('utf8').split(marker).slice(1)) {
    const [head, ...rest] = part.split('\r\n\r\n');
    const name = /name="([^"]*)"/.exec(head)?.[1];
    if (!name) continue;
    fields[name] = { value: rest.join('\r\n\r\n').replace(/\r\n$/, ''), fileName: /filename="([^"]*)"/.exec(head)?.[1] ?? '' };
  }
  return fields;
}

const server = createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const origin = req.headers.origin ?? '';
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const buffer = Buffer.concat(chunks);
    if (url.pathname === '/health') return json(res, 200, { ok: true });
    if (url.pathname === '/__setup') {
      Object.assign(state, { origins: [], token: '', parts: [], tagParts: {}, mode: '', imports: [], models: {} }, JSON.parse(buffer.toString() || '{}'));
      return json(res, 200, { ok: true });
    }
    if (url.pathname === '/__imports') return json(res, 200, state.imports);
    if (state.mode === 'error') return json(res, 500, { ok: false, error: 'boom' }, cors(origin, 'GET') ?? {});
    const isExport = url.pathname === '/parts-export.php';
    const isImport = url.pathname === '/parts-api.php' && url.searchParams.get('action') === 'moc_import';
    if (url.pathname === '/model-api.php' && url.searchParams.get('action') === 'file') {
      // the model file (Studstash ModelApi::file): byte for byte, CORS only for the allowed origins
      const headers = cors(origin, 'GET');
      if (req.method === 'OPTIONS') {
        if (!headers) return denied(res);
        res.writeHead(204, headers);
        return res.end();
      }
      if (origin && !headers) return denied(res);
      const model = state.models[`${url.searchParams.get('id')} ${url.searchParams.get('n') ?? '1'}`];
      if (!model) return json(res, 404, { ok: false, error: 'This set has no 3D model' }, headers ?? {});
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Disposition': `inline; filename="${model.name}"`, ...(headers ?? {}) });
      return res.end(model.text);
    }
    if (!isExport && !isImport) return json(res, 404, { ok: false, error: 'No such page' });
    const headers = cors(origin, isExport ? 'GET' : 'POST');
    if (req.method === 'OPTIONS') {
      if (!headers) return denied(res);
      res.writeHead(204, headers);
      return res.end();
    }
    if (origin && !headers) return denied(res);
    if (isExport) {
      const tag = url.searchParams.get('tag') ?? '';
      const parts = tag ? (state.tagParts[tag] ?? []) : state.parts;
      return json(res, 200, { ok: true, tag, parts }, headers ?? {});
    }
    if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'POST required' }, headers ?? {});
    if (req.headers['x-studstash-token'] !== state.token || state.token === '') {
      return json(res, 403, { ok: false, kind: 'simple_mode', error: 'Not allowed in simple mode' }, headers ?? {});
    }
    const f = parseMultipart(req.headers['content-type'], buffer);
    if (!/^Part,Color,Quantity/.test(f.file?.value ?? '')) return json(res, 400, { ok: false, kind: 'invalid', error: 'Not a Rebrickable CSV' }, headers ?? {});
    state.imports.push({ name: f.name?.value, source: f.source?.value, fileName: f.file.fileName, csv: f.file.value, token: req.headers['x-studstash-token'] });
    return json(res, 200, { ok: true, slug: (f.name?.value ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-') }, headers ?? {});
  });
});

if (import.meta.url === `file://${process.argv[1]}`) {
  const i = process.argv.indexOf('--port');
  const port = i > 0 ? Number(process.argv[i + 1]) : 8124;
  server.listen(port, '127.0.0.1', () => console.log(`simulated Studstash on http://127.0.0.1:${port}/`));
}
