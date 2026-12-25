// Stand-ins for the container smoke tests of the AI chat (#148), on the host:
//   node tests/smoke/chat-stub.mjs chat-server PORT TOKEN   the MCP server's /chat (for the app image's api/ai-chat)
//   node tests/smoke/chat-stub.mjs provider PORT             an OpenAI-compatible endpoint that builds a small house
// Every request is written to stdout as one JSON line, so the smoke test can check what arrived.
import { createServer } from 'node:http';

const [role, portText, token] = process.argv.slice(2);
const port = Number(portText);

const read = async (req) => {
  let text = '';
  for await (const chunk of req) text += chunk;
  return text;
};
const json = (res, status, body) => {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
};

let settings = { ready: true, provider: 'anthropic', endpoint: '', model: '', defaults: { endpoint: 'https://api.anthropic.com', model: 'm' }, keySet: true, keyNeeded: true, host: 'api.anthropic.com', env: [] };

async function chatServer(req, res) {
  const body = await read(req);
  console.log(JSON.stringify({ method: req.method, url: req.url, auth: req.headers.authorization === `Bearer ${token}`, body }));
  if (req.headers.authorization !== `Bearer ${token}`) return json(res, 401, { error: 'token' });
  if (req.url === '/chat/status') return json(res, 200, settings);
  if (req.url === '/chat/settings') {
    settings = { ...settings, ...JSON.parse(body) };
    return json(res, 200, settings);
  }
  if (req.url.startsWith('/chat?conversation=') && req.method === 'DELETE') return json(res, 200, { ok: true });
  if (req.url === '/chat' && req.method === 'POST') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.write(`data: ${JSON.stringify({ type: 'start', conversation: 'c1' })}\n\n`);
    await new Promise((done) => setTimeout(done, 300));
    res.write(`data: ${JSON.stringify({ type: 'text', text: `echo: ${JSON.parse(body).message}` })}\n\n`);
    res.end(`data: ${JSON.stringify({ type: 'done', stop: 'done' })}\n\n`);
    return undefined;
  }
  return json(res, 404, { error: 'not found' });
}

let step = 0;
async function provider(req, res) {
  const body = await read(req);
  console.log(JSON.stringify({ method: req.method, url: req.url, auth: req.headers.authorization ?? '', body }));
  if (req.url !== '/v1/chat/completions') return json(res, 404, { error: 'not found' });
  step += 1;
  const call = (id, name, args) => ({ id, type: 'function', function: { name, arguments: JSON.stringify(args) } });
  const message = step % 2 === 1
    ? { role: 'assistant', content: '', tool_calls: [call('a', 'new_model', { name: 'Chat house' }), call('b', 'place_part', { part: '3001', colour: 'red', on_baseplate: { column: 4, row: 4 } })] }
    : { role: 'assistant', content: 'Built a red brick.' };
  return json(res, 200, { choices: [{ message, finish_reason: message.tool_calls ? 'tool_calls' : 'stop' }] });
}

createServer((req, res) => {
  if (req.url === '/health') return res.end('ok\n');
  return (role === 'provider' ? provider : chatServer)(req, res);
}).listen(port, '0.0.0.0');
