// "Design with AI" (#148): a chat panel for grown-ups. The page sends each message to api/ai-chat;
// the app's container passes it on to the MCP server's chat (tools/mcp/chat.js), which asks the
// configured AI provider and builds with the MCP tools in the shared model folder. The provider's key
// and the MCP token stay on the servers; this page only learns whether a key is set. Progress comes
// back as a stream of small events; the model itself follows by live reload (live-reload.js).
//
// Off by default: the panel exists only when config.json's `ai.chat` says the container can reach a
// chat server and that server answers. All AI features are for grown-ups (Philipp, 2026-12-10): in a
// kids profile the panel shows only when `ai.kids` (or this browser's choice, live-reload.js) allows.
import { t } from './i18n.js';
import { readAiKids } from './live-reload.js';
import { loadModel } from './model-store.js';

/** The rule: the chat is there, and the profile is not a kids profile unless kids may have it. */
export const chatAllowed = ({ chat, kids, aiKids }) => chat === true && (!kids || aiKids === true);

/** Splits a text/event-stream buffer into the JSON events of complete blocks and the rest. */
export function parseEvents(buffer) {
  const events = [];
  let rest = buffer.replace(/\r\n/g, '\n');
  for (let i = rest.indexOf('\n\n'); i >= 0; i = rest.indexOf('\n\n')) {
    const data = rest.slice(0, i).split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trimStart()).join('\n');
    rest = rest.slice(i + 2);
    if (!data) continue; // a comment that keeps the connection open
    try {
      events.push(JSON.parse(data));
    } catch { /* not an event of ours */ }
  }
  return { events, rest };
}

/** The plain-words problem of a refused request. */
async function problem(res) {
  let body = {};
  try { body = await res.json(); } catch { /* no JSON */ }
  if (res.status === 403 && body.error === 'pin') return t('pin.wrong');
  const text = body.message ?? (typeof body.error === 'string' ? body.error : '');
  return text || t('ai_chat.unreachable');
}

/** Talks to api/ai-chat. */
export function createChatClient({ fetchFn = globalThis.fetch.bind(globalThis), base = 'api/ai-chat' } = {}) {
  const headers = { 'X-Studbench': 'ai-chat', 'Content-Type': 'application/json' };
  async function call(query, init = {}) {
    let res;
    try {
      res = await fetchFn(`${base}?${query}`, { cache: 'no-store', ...init });
    } catch (err) {
      if (err.name === 'AbortError') throw err;
      throw new Error(t('ai_chat.unreachable'), { cause: err });
    }
    if (!res.ok) throw new Error(await problem(res));
    return res;
  }
  return {
    /** The server's settings as the page may see them ({ ready, provider, endpoint, model, keySet, host, env, defaults }). */
    async status() { return (await call('status')).json(); },
    /** Changes the settings; `pin` the grown-ups' PIN when one is set. */
    async save(settings, pin = '') {
      return (await call('settings', { method: 'POST', headers: { ...headers, 'X-Studbench-Pin': pin }, body: JSON.stringify(settings) })).json();
    },
    async forget(id) { await call(`forget=${encodeURIComponent(id)}`, { method: 'POST', headers }); },
    /** Sends a message; every event of the answer goes to `onEvent` as it comes. */
    async send(body, onEvent, signal) {
      const res = await call('send', { method: 'POST', headers, body: JSON.stringify(body), signal });
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        const r = parseEvents(buffer + decoder.decode(value, { stream: true }));
        buffer = r.rest;
        for (const e of r.events) await onEvent(e);
      }
      const last = parseEvents(`${buffer}${decoder.decode()}\n\n`);
      for (const e of last.events) await onEvent(e);
      if (!last.events.length && buffer.trim()) {
        // a plain answer instead of a stream: the request was refused on the way
        let message = t('ai_chat.unreachable');
        try { message = JSON.parse(buffer).message ?? JSON.parse(buffer).error ?? message; } catch { /* keep */ }
        await onEvent({ type: 'error', message });
      }
    },
  };
}

/**
 * Wires the panel (main.js). `ui`: { open, panel, log, form, input, send, stop, fresh, status, where,
 * settings, env, provider, endpoint, model, models, modelsLink, key, keyClear, save, settingsStatus, note, close, name }.
 */
export async function initAiChat(app, ui, { storage = globalThis.localStorage, client = createChatClient() } = {}) {
  const ai = app.config.ai;
  if (!ai.chat) return null;
  let state = null;
  let conversation = null;
  let running = null;
  const say = (el, text, kind = 'info') => {
    el.textContent = text;
    el.dataset.state = kind;
  };
  const allowed = () => state !== null && app.shared.state === 'on' && chatAllowed({ chat: true, kids: app.profiles.kids, aiKids: readAiKids(storage, ai.kids) });

  function add(kind, text) {
    const line = document.createElement('div');
    line.className = `ai-line ai-${kind}`;
    line.textContent = text;
    ui.log.append(line);
    line.scrollIntoView?.({ block: 'nearest' });
    return line;
  }

  function fill() {
    ui.provider.value = state.provider;
    ui.endpoint.value = state.endpoint;
    ui.endpoint.placeholder = state.defaults.endpoint;
    ui.model.value = state.model;
    ui.model.placeholder = t('ai_chat.model_needed');
    showModels();
    ui.key.value = '';
    ui.key.placeholder = t(state.keySet ? 'ai_chat.key_kept' : state.keyNeeded ? 'ai_chat.key_needed' : 'ai_chat.key_optional');
    const fixed = { provider: ui.provider, endpoint: ui.endpoint, model: ui.model, key: ui.key };
    for (const [key, el] of Object.entries(fixed)) el.disabled = state.env.includes(key);
    ui.keyClear.checked = false;
    ui.keyClear.disabled = !state.keySet || state.env.includes('key');
    ui.env.hidden = state.env.length === 0;
    ui.where.textContent = t('ai_chat.where', { host: state.host });
    ui.note.textContent = t('ai_chat.note', { host: state.host });
    ui.send.disabled = !state.ready || running !== null;
    if (!state.ready) {
      // no model is named by Studbench: without one the note says where to find the provider's list
      say(ui.status, t(state.model ? 'ai_chat.not_ready' : 'ai_chat.model_missing'), 'error');
      ui.status.dataset.setup = 'true';
      ui.settings.open = true;
    } else if (ui.status.dataset.setup === 'true') {
      say(ui.status, '');
      ui.status.dataset.setup = 'false';
    }
  }

  /** The link to the chosen provider's list of models, while no model is set. */
  function showModels() {
    ui.models.hidden = !!state.model;
    ui.modelsLink.href = state.models?.[ui.provider.value] ?? '';
  }

  function show() {
    const ok = allowed();
    ui.open.hidden = !ok;
    if (!ok && !ui.panel.hidden) ui.panel.hidden = true;
  }

  function busy(on) {
    ui.send.disabled = on || !state.ready;
    ui.stop.hidden = !on;
    ui.fresh.disabled = on;
    ui.panel.dataset.busy = String(on);
  }

  /** Opens a model the AI started or opened, when it belongs to this profile. */
  async function openModel(profile, name) {
    if (profile !== app.profiles.active.id || name === ui.name.value.trim()) return;
    await app.shared.syncProfile(profile);
    app.files.saveCurrent();
    await app.files.openKept(name);
  }

  /** Without live reload the open model is read again once the answer is complete. */
  async function follow() {
    const name = ui.name.value.trim();
    await app.shared.syncProfile(app.profiles.active.id);
    const ldr = loadModel(app.profiles.storage, name);
    if (ldr !== null) await app.files.openText(ldr, name, { live: true });
  }

  let tool = null;
  let changed = false;
  async function onEvent(e) {
    if (e.type === 'start') conversation = e.conversation;
    else if (e.type === 'text') add('ai', e.text);
    else if (e.type === 'tool') tool = add('tool', t('ai_chat.tool', { name: e.name }));
    else if (e.type === 'result' && tool) {
      tool.textContent = `${tool.textContent} ${e.ok ? '✓' : '✗'} ${e.text}`;
      tool.dataset.ok = String(e.ok);
    } else if (e.type === 'model') await openModel(e.profile, e.name);
    else if (e.type === 'changed') {
      changed = true;
      app.live?.check();
    } else if (e.type === 'error') add('error', e.message);
    else if (e.type === 'done' && e.stop !== 'done') add('error', t(`ai_chat.stop_${e.stop === 'refusal' || e.stop === 'length' ? e.stop : 'steps'}`));
  }

  ui.form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const message = ui.input.value.trim();
    if (!message || running) return;
    add('you', message);
    ui.input.value = '';
    say(ui.status, t('ai_chat.working'));
    running = new AbortController();
    busy(true);
    changed = false;
    tool = null;
    const open = ui.name.value.trim();
    try {
      app.files.saveCurrent();
      const model = open && loadModel(app.profiles.storage, open) !== null ? open : '';
      await client.send({ conversation, message, profile: app.profiles.active.id, model }, onEvent, running.signal);
      say(ui.status, '');
    } catch (err) {
      add('error', err.name === 'AbortError' ? t('ai_chat.stopped') : err.message);
      say(ui.status, '');
    } finally {
      running = null;
      busy(false);
      if (changed && !app.live) await follow().catch(() => {});
    }
  });
  ui.input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      ui.form.requestSubmit();
    }
  });
  ui.stop.addEventListener('click', () => running?.abort());
  ui.fresh.addEventListener('click', async () => {
    if (conversation) await client.forget(conversation).catch(() => {});
    conversation = null;
    ui.log.replaceChildren();
    say(ui.status, t('ai_chat.new_chat_started'));
    ui.input.focus();
  });
  ui.provider.addEventListener('change', () => {
    ui.endpoint.placeholder = t('ai_chat.provider_default');
    showModels();
  });
  ui.save.addEventListener('click', async () => {
    if (!(await app.pin.require(t('ai_chat.settings_pin')))) {
      say(ui.settingsStatus, t('ai_chat.settings_kept'));
      return;
    }
    const wanted = {};
    for (const key of ['provider', 'endpoint', 'model']) if (!ui[key].disabled) wanted[key] = ui[key].value.trim();
    if (!ui.key.disabled && ui.key.value) wanted.key = ui.key.value;
    if (ui.keyClear.checked) wanted.clearKey = true;
    ui.save.disabled = true;
    try {
      state = await client.save(wanted, app.pin.header);
      fill();
      say(ui.settingsStatus, t(state.ready ? 'ai_chat.saved' : 'ai_chat.saved_not_ready'), state.ready ? 'ok' : 'error');
    } catch (err) {
      say(ui.settingsStatus, err.message, 'error');
    } finally {
      ui.save.disabled = false;
    }
  });
  ui.open.addEventListener('click', () => {
    ui.panel.hidden = false;
    ui.input.focus();
  });
  ui.close.addEventListener('click', () => {
    running?.abort();
    ui.panel.hidden = true;
    ui.open.focus();
  });
  document.addEventListener('studbench-kids', () => {
    conversation = null; // a conversation belongs to one profile
    show();
  });

  try {
    state = await client.status();
  } catch (err) {
    console.warn(`AI chat: ${err.message}`);
    return null;
  }
  fill();
  show();
  return {
    get state() { return state; },
    get conversation() { return conversation; },
  };
}
