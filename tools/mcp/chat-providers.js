// The AI providers of the chat (#148), over plain HTTP (fetch): the Anthropic Messages API and any
// OpenAI-compatible chat completions endpoint (a local Ollama, for example). Each turns the MCP
// tools into its own tool definitions, asks for one step and gives back the text, the tool calls and
// the message to keep, and turns the tools' answers into its own messages. The key goes only into the
// request headers; it is never part of an error text.

export const ANTHROPIC_VERSION = '2026-10-21';
const TIMEOUT_MS = 180_000;
const MAX_TOOL_TEXT = 20_000;
// models that take Anthropic's server-side fallback on a refusal (only sent to Anthropic's own API)
const FALLBACK_MODELS = /^claude-(opus-5|fable-5|sonnet-5-5)/;

/** An input schema the providers take: the MCP tool's JSON schema without its $schema line. */
export function schemaOf(tool) {
  const schema = { ...(tool.inputSchema ?? {}) };
  delete schema.$schema;
  return { type: 'object', properties: {}, ...schema };
}

/** The text of an MCP tool answer, shortened; pictures are counted, not included. */
export function toolText(result) {
  const parts = [];
  for (const c of result.content ?? []) {
    if (c.type === 'text') parts.push(c.text);
    else if (c.type === 'resource') parts.push(c.resource?.text ? `${c.resource.uri}:\n${c.resource.text}` : String(c.resource?.uri ?? ''));
    else if (c.type === 'resource_link') parts.push(`File: ${c.name} (${c.uri})`);
  }
  const text = parts.join('\n');
  return text.length > MAX_TOOL_TEXT ? `${text.slice(0, MAX_TOOL_TEXT)}\n[shortened]` : text;
}

async function post(fetchFn, url, headers, body, signal, name) {
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  let res;
  try {
    res = await fetchFn(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
  } catch (err) {
    if (signal?.aborted) throw new Error('Stopped.', { cause: err });
    throw new Error(`${name} could not be reached (${err.cause?.code ?? err.name}).`, { cause: err });
  }
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { /* not JSON: said below */ }
  if (!res.ok) {
    const said = data?.error?.message ?? (typeof data?.error === 'string' ? data.error : '');
    throw new Error(`${name} answered ${res.status}${said ? `: ${String(said).slice(0, 300)}` : '.'}`);
  }
  if (!data) throw new Error(`${name} did not answer with JSON.`);
  return data;
}

/** The Anthropic Messages API. */
export function anthropicProvider({ endpoint, model, key, fetchFn = globalThis.fetch }) {
  const url = /\/v1\/messages$/.test(endpoint) ? endpoint : `${endpoint}/v1/messages`;
  const official = new URL(url).host === 'api.anthropic.com';
  return {
    name: 'Anthropic',
    tools: (list) => list.map((t) => ({ name: t.name, description: t.description ?? '', input_schema: schemaOf(t) })),
    userMessage: (text) => ({ role: 'user', content: text }),
    async step({ system, messages, tools, signal }) {
      const body = { model, max_tokens: 16000, system, tools, messages };
      const headers = { 'x-api-key': key, 'anthropic-version': ANTHROPIC_VERSION };
      if (official && FALLBACK_MODELS.test(model)) {
        // a refusal by the safety classifiers goes on with another model instead of stopping the chat
        body.fallbacks = 'default';
        headers['anthropic-beta'] = 'server-side-fallback-2026-07-01';
      }
      const data = await post(fetchFn, url, headers, body, signal, 'Anthropic');
      const content = Array.isArray(data.content) ? data.content : [];
      return {
        // the answer is kept unchanged (thinking blocks included), as the API wants it back
        keep: { role: 'assistant', content },
        texts: content.filter((b) => b.type === 'text' && b.text).map((b) => b.text),
        calls: content.filter((b) => b.type === 'tool_use').map((b) => ({ id: b.id, name: b.name, input: b.input ?? {} })),
        stop: data.stop_reason === 'tool_use' ? 'tools' : data.stop_reason === 'refusal' ? 'refusal' : data.stop_reason === 'max_tokens' ? 'length' : 'done',
      };
    },
    /** One user message with every result, pictures included. */
    results: (done) => [{
      role: 'user',
      content: done.map(({ call, result, error }) => {
        const content = [{ type: 'text', text: error ?? (toolText(result) || 'Done.') }];
        for (const c of result?.content ?? []) {
          if (c.type === 'image') content.push({ type: 'image', source: { type: 'base64', media_type: c.mimeType, data: c.data } });
        }
        return { type: 'tool_result', tool_use_id: call.id, content, ...(error || result?.isError ? { is_error: true } : {}) };
      }),
    }],
  };
}

/** An OpenAI-compatible chat completions endpoint. */
export function openaiProvider({ endpoint, model, key, fetchFn = globalThis.fetch }) {
  const url = /\/chat\/completions$/.test(endpoint) ? endpoint : `${endpoint}/chat/completions`;
  return {
    name: 'The AI endpoint',
    tools: (list) => list.map((t) => ({ type: 'function', function: { name: t.name, description: t.description ?? '', parameters: schemaOf(t) } })),
    userMessage: (text) => ({ role: 'user', content: text }),
    async step({ system, messages, tools, signal }) {
      const data = await post(fetchFn, url, key ? { Authorization: `Bearer ${key}` } : {}, { model, messages: [{ role: 'system', content: system }, ...messages], tools }, signal, 'The AI endpoint');
      const choice = data.choices?.[0];
      const message = choice?.message ?? { role: 'assistant', content: '' };
      const calls = (message.tool_calls ?? []).map((c) => {
        let input = {};
        let bad = '';
        try {
          input = typeof c.function?.arguments === 'string' ? JSON.parse(c.function.arguments || '{}') : (c.function?.arguments ?? {});
        } catch {
          bad = 'The arguments were not valid JSON. Call the tool again with valid JSON arguments.';
        }
        return { id: c.id, name: c.function?.name ?? '', input, ...(bad ? { bad } : {}) };
      });
      return {
        keep: { role: 'assistant', content: message.content ?? '', ...(message.tool_calls?.length ? { tool_calls: message.tool_calls } : {}) },
        texts: typeof message.content === 'string' && message.content.trim() ? [message.content] : [],
        calls,
        stop: calls.length ? 'tools' : choice?.finish_reason === 'length' ? 'length' : 'done',
      };
    },
    /** One tool message per call; pictures cannot go into tool messages and are left out. */
    results: (done) => done.map(({ call, result, error }) => ({
      role: 'tool',
      tool_call_id: call.id,
      content: `${error || result?.isError ? 'Error: ' : ''}${error ?? (toolText(result) || 'Done.')}${result?.content?.some((c) => c.type === 'image') ? '\n[The picture is left out: this endpoint takes no pictures in tool answers.]' : ''}`,
    })),
  };
}

/** The provider for the effective settings (chat-config.js effective()). */
export function makeProvider(settings, fetchFn = globalThis.fetch) {
  return settings.provider === 'openai' ? openaiProvider({ ...settings, fetchFn }) : anthropicProvider({ ...settings, fetchFn });
}
