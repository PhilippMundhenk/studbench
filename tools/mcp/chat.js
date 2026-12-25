// The AI chat (#148): "Design with AI" in the app. A message from the page goes to the configured
// provider together with the MCP server's own tools (server.js) as tool definitions; the tool calls
// run against a session of that server, so the model is built in the shared model folder and the
// browser follows it by live reload. One conversation keeps its messages and its open model for a
// while (CONVERSATION_TTL_MS). Progress goes to `emit` as small events the page shows as it goes.
//
// Only LDraw data and the user's own models reach the provider: the tools expose nothing else (see
// docs/SOURCES.md, "AI and MCP").
import { randomUUID } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { INSTRUCTIONS } from './server.js';
import { effective } from './chat-config.js';
import { makeProvider } from './chat-providers.js';

export const MAX_MESSAGE = 4000;
export const MAX_CONVERSATIONS = 16;
export const CONVERSATION_TTL_MS = 30 * 60 * 1000;
const PROFILE = /^[A-Za-z0-9_-]{1,32}$/;
// tools after which the open model changed (the page looks again at once)
const WRITES = new Set(['new_model', 'place_part', 'move_part', 'turn_part', 'remove_part']);

export const SYSTEM = `${INSTRUCTIONS}
You are the "Design with AI" assistant inside the Studbench app. The person sees the model in the app while you build; every change shows there by itself.
Build what they ask for with the tools, step by step: find parts with search_parts, place them, and check the result with describe_model. Keep models stable (no floating parts) unless asked otherwise.
Answer briefly, in the language the person writes in. Say what you built or changed; ask when a wish is unclear.`;

/** The first line of a tool answer, for the progress shown in the page. */
const firstLine = (text) => String(text ?? '').split('\n')[0].slice(0, 300);

/** The JSON part of a tool answer (after the summary line), or null. */
function answerData(result) {
  const text = result?.content?.find((c) => c.type === 'text')?.text ?? '';
  const i = text.indexOf('\n');
  try { return i < 0 ? null : JSON.parse(text.slice(i + 1)); } catch { return null; }
}

/**
 * The chat. `settings()` the current chat settings (chat-config.js), `makeServer(profile)` a new MCP
 * server for a profile, `fetchFn` for the provider, `now` the clock.
 */
export function createChat({ settings, makeServer, fetchFn = globalThis.fetch, now = Date.now }) {
  const conversations = new Map(); // id -> { profile, client, messages, open, used, busy }

  function sweep() {
    for (const [id, c] of conversations) {
      if (!c.busy && now() - c.used > CONVERSATION_TTL_MS) close(id);
    }
    if (conversations.size < MAX_CONVERSATIONS) return;
    const idle = [...conversations].filter(([, c]) => !c.busy).sort((a, b) => a[1].used - b[1].used);
    if (!idle.length) throw Object.assign(new Error('Too many chats at once. Try again in a moment.'), { status: 503 });
    close(idle[0][0]);
  }

  function close(id) {
    const c = conversations.get(id);
    conversations.delete(id);
    c?.client.close().catch(() => {});
  }

  async function conversation(id, profile) {
    const known = typeof id === 'string' ? conversations.get(id) : undefined;
    if (known && known.profile === profile) return { id, c: known };
    sweep();
    const server = makeServer(profile);
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'studbench-chat', version: '1' });
    await Promise.all([server.connect(a), client.connect(b)]);
    const { tools } = await client.listTools();
    const c = { profile, client, tools, messages: [], open: null, used: now(), busy: false };
    const fresh = randomUUID();
    conversations.set(fresh, c);
    return { id: fresh, c };
  }

  /**
   * Runs one message: `body` { conversation, message, profile, model (the name open in the app) },
   * `emit(event)` for the progress, `signal` stops it. Resolves when the answer is complete.
   */
  async function send(body, emit, signal) {
    const message = typeof body?.message === 'string' ? body.message.trim() : '';
    if (!message || message.length > MAX_MESSAGE) throw Object.assign(new Error(`Write a message of at most ${MAX_MESSAGE} characters.`), { status: 400 });
    const profile = body.profile ?? 'main';
    if (typeof profile !== 'string' || !PROFILE.test(profile)) throw Object.assign(new Error('The profile is not valid.'), { status: 400 });
    const s = effective(settings());
    if (!s.ready) throw Object.assign(new Error('The AI chat is not set up: choose a provider and a model, and a key where needed.'), { status: 409 });
    const { id, c } = await conversation(body.conversation, profile);
    if (c.busy) throw Object.assign(new Error('This chat is still busy with the last message.'), { status: 409 });
    c.busy = true;
    c.used = now();
    const before = c.messages.length;
    emit({ type: 'start', conversation: id });
    try {
      const provider = makeProvider(s, fetchFn);
      let note = '';
      const wanted = typeof body.model === 'string' ? body.model.trim().slice(0, 60) : '';
      if (wanted && wanted !== c.open) {
        const r = await c.client.callTool({ name: 'open_model', arguments: { name: wanted } });
        if (r.isError) note = `(The app shows "${wanted}", which is not in the shared model folder yet. Start a new model unless the person names another one.)`;
        else {
          c.open = wanted;
          note = `(The app shows the model "${wanted}"; it is open for the tools.)`;
        }
      }
      c.messages.push(provider.userMessage(note ? `${note}\n\n${message}` : message));
      const tools = provider.tools(c.tools);
      for (let step = 0; step < s.maxSteps; step += 1) {
        const answer = await provider.step({ system: SYSTEM, messages: c.messages, tools, signal });
        c.messages.push(answer.keep);
        for (const text of answer.texts) emit({ type: 'text', text });
        if (answer.stop === 'refusal') {
          emit({ type: 'done', stop: 'refusal' });
          return;
        }
        if (answer.stop !== 'tools' || !answer.calls.length) {
          emit({ type: 'done', stop: answer.stop });
          return;
        }
        const done = [];
        for (const call of answer.calls) {
          emit({ type: 'tool', name: call.name, input: call.input });
          if (call.bad) {
            done.push({ call, error: call.bad });
            emit({ type: 'result', name: call.name, ok: false, text: call.bad });
            continue;
          }
          const result = await c.client.callTool({ name: call.name, arguments: call.input }).catch((err) => ({ isError: true, content: [{ type: 'text', text: err.message }] }));
          done.push({ call, result });
          const ok = !result.isError;
          emit({ type: 'result', name: call.name, ok, text: firstLine(result.content?.find((x) => x.type === 'text')?.text) });
          if (ok && (call.name === 'new_model' || call.name === 'open_model')) {
            const data = answerData(result);
            if (data?.name) {
              c.open = data.name;
              emit({ type: 'model', profile: data.profile ?? profile, name: data.name });
            }
          }
          if (ok && WRITES.has(call.name)) emit({ type: 'changed', name: c.open });
        }
        c.messages.push(...provider.results(done));
        if (signal?.aborted) throw new Error('Stopped.');
      }
      emit({ type: 'done', stop: 'steps' });
    } catch (err) {
      // the conversation stays as it was before this message, so the next one starts clean
      c.messages.length = before;
      throw err;
    } finally {
      c.busy = false;
      c.used = now();
    }
  }

  return {
    send,
    /** Forgets a conversation (the page's "New chat"). */
    forget(id) { if (conversations.has(id) && !conversations.get(id).busy) close(id); },
    get size() { return conversations.size; },
    async close() { for (const id of [...conversations.keys()]) close(id); },
  };
}
