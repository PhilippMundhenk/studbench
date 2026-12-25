import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chatAllowed, createChatClient, parseEvents } from '../../public/js/ai-chat.js';

test('the grown-ups rule: kids profiles get the chat only when allowed', () => {
  assert.equal(chatAllowed({ chat: true, kids: false, aiKids: false }), true);
  assert.equal(chatAllowed({ chat: true, kids: true, aiKids: false }), false);
  assert.equal(chatAllowed({ chat: true, kids: true, aiKids: true }), true);
  assert.equal(chatAllowed({ chat: false, kids: false, aiKids: true }), false);
});

test('parseEvents takes complete blocks and keeps the rest', () => {
  const r = parseEvents('data: {"type":"start"}\r\n\r\n: still working\n\ndata: not json\n\ndata: {"type":"text",\ndata: "text":"a"}\n\ndata: {"type":"do');
  assert.deepEqual(r.events, [{ type: 'start' }, { type: 'text', text: 'a' }]);
  assert.equal(r.rest, 'data: {"type":"do');
});

const stream = (chunks, status = 200) => new Response(new ReadableStream({
  start(controller) {
    for (const c of chunks) controller.enqueue(new TextEncoder().encode(c));
    controller.close();
  },
}), { status, headers: { 'Content-Type': 'text/event-stream' } });

test('the client: status, settings with the PIN, forget and a streamed answer', async () => {
  const seen = [];
  const answers = [
    Response.json({ ready: true }),
    Response.json({ ready: false }),
    Response.json({ ok: true }),
    stream(['data: {"type":"start","conversation":"c"}\n', '\ndata: {"type":"text","text":"hi"}\n\n', 'data: {"type":"done","stop":"done"}']),
  ];
  const client = createChatClient({ fetchFn: async (url, init) => { seen.push({ url, init }); return answers.shift(); } });
  assert.deepEqual(await client.status(), { ready: true });
  assert.deepEqual(await client.save({ model: 'm' }, '4711'), { ready: false });
  await client.forget('a b');
  const events = [];
  await client.send({ message: 'x' }, (e) => events.push(e));
  assert.deepEqual(events.map((e) => e.type), ['start', 'text', 'done']);
  assert.equal(seen[0].url, 'api/ai-chat?status');
  assert.equal(seen[1].url, 'api/ai-chat?settings');
  assert.equal(seen[1].init.headers['X-Studbench-Pin'], '4711');
  assert.equal(seen[1].init.headers['X-Studbench'], 'ai-chat');
  assert.equal(seen[2].url, 'api/ai-chat?forget=a%20b');
  assert.equal(seen[3].init.body, '{"message":"x"}');
});

test('the client: refusals in plain words', async () => {
  const answers = [
    Response.json({ error: 'pin', message: 'That PIN is not right.' }, { status: 403 }),
    Response.json({ error: 'off', message: 'The AI chat is not set up on this server.' }, { status: 404 }),
    Response.json({ error: 'This chat is still busy.' }, { status: 409 }),
    new Response('<html>', { status: 502 }),
    stream(['{"error":"Write a message."}']),
    stream(['plain text']),
  ];
  const client = createChatClient({ fetchFn: async () => { const a = answers.shift(); if (a instanceof Error) throw a; return a; } });
  await assert.rejects(client.save({}), /That PIN is not right|PIN/);
  await assert.rejects(client.status(), /not set up on this server/);
  await assert.rejects(client.send({}, () => {}), /still busy/);
  await assert.rejects(client.status(), /cannot be reached/);
  const events = [];
  await client.send({}, (e) => events.push(e));
  await client.send({}, (e) => events.push(e));
  assert.deepEqual(events, [{ type: 'error', message: 'Write a message.' }, { type: 'error', message: 'The AI chat cannot be reached right now.' }]);

  const down = createChatClient({ fetchFn: async () => { throw new TypeError('Failed to fetch'); } });
  await assert.rejects(down.status(), /cannot be reached right now/);
  const stopped = createChatClient({ fetchFn: async () => { throw new DOMException('stopped', 'AbortError'); } });
  await assert.rejects(stopped.send({}, () => {}), (err) => err.name === 'AbortError');
});
