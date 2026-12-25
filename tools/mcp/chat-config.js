// Settings of the AI chat (#148): the `chat` section of the data folder's config.json, then
// STUDBENCH_CHAT_* environment variables (they win and cannot be changed from the page). The API key
// is a secret: it stays in this process and in config.json, the page only learns whether one is set.
// The page's settings form writes the section back (saveChatSettings), keeping the rest of the file.
import { readFile, rename, writeFile } from 'node:fs/promises';

// No model is named anywhere in Studbench: the model is a required setting (the provider's own list
// of models says which there are).
export const PROVIDERS = Object.freeze({
  // the Anthropic Messages API
  anthropic: Object.freeze({ endpoint: 'https://api.anthropic.com', keyNeeded: true, models: 'https://platform.claude.com/docs/en/about-claude/models/overview' }),
  // any OpenAI-compatible chat completions endpoint, e.g. a local Ollama (http://ollama:11434/v1)
  // (Ollama lists its models at https://ollama.com/search)
  openai: Object.freeze({ endpoint: 'https://api.openai.com/v1', keyNeeded: false, models: 'https://platform.openai.com/docs/models' }),
});

export const CHAT_DEFAULTS = Object.freeze({
  // the address of this server as the app's container reaches it; read by the app's container only
  server: '',
  provider: 'anthropic',
  // the provider's base address; empty: the provider's own
  endpoint: '',
  // the model, as the provider names it; required (empty: the chat is not ready)
  model: '',
  key: '',
  // at most this many requests to the provider per message (each may call several tools)
  maxSteps: 25,
});

export const CHAT_ENV = Object.freeze({
  provider: 'STUDBENCH_CHAT_PROVIDER', endpoint: 'STUDBENCH_CHAT_ENDPOINT', model: 'STUDBENCH_CHAT_MODEL',
  key: 'STUDBENCH_CHAT_KEY', maxSteps: 'STUDBENCH_CHAT_MAX_STEPS',
});
// the keys the page may change (when they do not come from the environment)
export const EDITABLE = Object.freeze(['provider', 'endpoint', 'model', 'key']);

/** An http(s) address without user and password, or '' when the value is none. */
export function cleanEndpoint(value) {
  if (typeof value !== 'string' || value.trim() === '') return '';
  const url = new URL(value.trim());
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('The endpoint must be an http or https address.');
  if (url.username || url.password) throw new Error('Put the key into the key field, not into the address.');
  return url.href.replace(/\/+$/, '');
}

function check(key, value) {
  if (key === 'provider') {
    if (!(value in PROVIDERS)) throw new Error('The provider must be "anthropic" or "openai".');
    return value;
  }
  if (key === 'maxSteps') {
    const n = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
    if (!Number.isInteger(n) || n < 1 || n > 100) throw new Error('maxSteps must be a whole number from 1 to 100.');
    return n;
  }
  if (typeof value !== 'string' || value.length > 500) throw new Error(`"${key}" must be a text.`);
  return key === 'endpoint' ? cleanEndpoint(value) : value.trim();
}

/**
 * The chat settings: { settings, env: [keys set by the environment], warnings }. `raw` the parsed
 * config.json (or {}), `env` the environment.
 */
export function chatSettings(raw, env = process.env) {
  const settings = { ...CHAT_DEFAULTS };
  const warnings = [];
  const section = raw?.chat && typeof raw.chat === 'object' && !Array.isArray(raw.chat) ? raw.chat : {};
  for (const [key, value] of Object.entries(section)) {
    if (!(key in CHAT_DEFAULTS)) { warnings.push(`config.json: unknown key "chat.${key}" ignored`); continue; }
    if (key === 'server') { settings.server = String(value); continue; }
    try { settings[key] = check(key, value); } catch (err) { warnings.push(`config.json chat.${key}: ${err.message} Ignored.`); }
  }
  const fromEnv = [];
  for (const [key, name] of Object.entries(CHAT_ENV)) {
    if (env[name] === undefined) continue;
    try {
      settings[key] = check(key, env[name]);
      fromEnv.push(key);
    } catch (err) { warnings.push(`${name}: ${err.message} Ignored.`); }
  }
  return { settings, env: fromEnv, warnings };
}

/** What the provider calls use: the endpoint and model with the provider's defaults filled in. */
export function effective(settings) {
  const p = PROVIDERS[settings.provider];
  const endpoint = settings.endpoint || p.endpoint;
  const model = settings.model;
  const ready = !!model && (!p.keyNeeded || !!settings.key);
  return { provider: settings.provider, endpoint, model, key: settings.key, maxSteps: settings.maxSteps, ready };
}

/** The settings as the page may see them: no key, only whether one is set. */
export function publicView(settings, env) {
  const e = effective(settings);
  return {
    ready: e.ready,
    provider: settings.provider,
    endpoint: settings.endpoint,
    model: settings.model,
    defaults: { endpoint: PROVIDERS[settings.provider].endpoint },
    // where each provider lists its models (Studbench names none)
    models: Object.fromEntries(Object.entries(PROVIDERS).map(([name, p]) => [name, p.models])),
    keySet: settings.key !== '',
    keyNeeded: PROVIDERS[settings.provider].keyNeeded,
    host: new URL(e.endpoint).host,
    env: [...env],
  };
}

/**
 * Applies a change from the page: `wanted` { provider, endpoint, model, key? } (an empty key keeps the
 * one set; `clearKey: true` removes it). Keys set by the environment cannot change. Gives the new
 * settings and the `chat` section to write.
 */
export function applyChange(current, env, wanted, section = {}) {
  if (!wanted || typeof wanted !== 'object') throw new Error('The settings are not valid.');
  const next = { ...current };
  const out = { ...section };
  for (const key of EDITABLE) {
    let value = wanted[key];
    if (key === 'key') {
      if (wanted.clearKey === true) value = '';
      else if (value === undefined || value === '') continue;
    }
    if (value === undefined) continue;
    const v = check(key, value);
    if (v === current[key] && !(key in section)) continue;
    if (env.includes(key)) throw new Error(`"${key}" is set by the server's environment and cannot be changed here.`);
    next[key] = v;
    out[key] = v;
  }
  return { settings: next, section: out };
}

/** Writes the `chat` section into config.json, keeping every other key; atomic (a new file renamed). */
export async function saveChatSection(file, section, { read = (f) => readFile(f, 'utf8'), write = writeFile, move = rename } = {}) {
  let raw = {};
  try {
    raw = JSON.parse(await read(file));
  } catch (err) {
    if (err.code !== 'ENOENT') throw new Error(`${file} could not be read, so the settings were not saved.`, { cause: err });
  }
  raw.chat = { ...(raw.chat && typeof raw.chat === 'object' ? raw.chat : {}), ...section };
  const temp = `${file}.chat-${process.pid}.tmp`;
  await write(temp, `${JSON.stringify(raw, null, 2)}\n`, { mode: 0o600 });
  await move(temp, file);
}
