// The Studstash address in the page's settings (#185). The server keeps it (api/studstash-url writes the data
// folder's config.json and the page's Content-Security-Policy), so every device on the network uses the same one.
// Pure functions with an injectable fetch, then the small panel. Without that endpoint (a plain static host, or the
// public service mode, #111) nothing is shown: the address then comes from config.json only.
import { studstashBase, studstashEnabled, fetchOwnedRows } from './studstash-client.js';
import { t } from './i18n.js';

const ENDPOINT = 'api/studstash-url';

/** True for an empty address (none) or http(s)://host[:port] with an optional path, as the server checks it. */
export function validAddress(text) {
  return text === '' || (text.length <= 200 && /^https?:\/\/[A-Za-z0-9.\-[\]:]+([/?#]\S*)?$/.test(text));
}

/** The server's state { url, locked, pin }, or null when the server offers no such setting. */
export async function loadAddress(fetchFn = (...args) => globalThis.fetch(...args)) {
  try {
    const res = await fetchFn(ENDPOINT, { cache: 'no-store' });
    if (!res.ok) return null;
    const data = await res.json();
    return typeof data?.url === 'string' ? { url: data.url, locked: data.locked === true, pin: data.pin === true } : null;
  } catch {
    return null;
  }
}

/** Saves the address; { ok, message } with the reason in plain words when it is refused. */
export async function saveAddress(url, { pinHeader = '', fetchFn = (...args) => globalThis.fetch(...args) } = {}) {
  try {
    const res = await fetchFn(ENDPOINT, {
      method: 'POST',
      headers: { 'X-Studbench': 'studstash-url', 'Content-Type': 'application/json', ...(pinHeader ? { 'X-Studbench-Pin': pinHeader } : {}) },
      body: JSON.stringify({ url }),
      cache: 'no-store',
    });
    if (res.ok) return { ok: true, message: '' };
    const kind = (await res.json().catch(() => null))?.error ?? '';
    const known = { pin: 'pin', locked: 'locked', url: 'invalid', storage: 'storage' };
    return { ok: false, kind, message: t(`studstash_address.${known[kind] ?? 'failed'}`) };
  } catch {
    return { ok: false, kind: 'network', message: t('studstash_address.unreachable') };
  }
}

/**
 * Wires the box. `ui`: box, input, locked (note), save, test, reload, status. Returns null (and keeps the box
 * hidden) when there is nothing to edit.
 */
export async function initStudstashAddress(app, ui, { fetchFn = (...args) => globalThis.fetch(...args), reload = () => globalThis.location.reload() } = {}) {
  if (app.config.mode === 'service') return null;
  const state = await loadAddress(fetchFn);
  if (!state) return null;
  const say = (text, kind = 'info') => {
    ui.status.textContent = text;
    ui.status.dataset.state = kind;
  };
  ui.box.hidden = false;
  ui.input.value = state.url;
  ui.input.readOnly = state.locked;
  ui.save.hidden = state.locked;
  ui.locked.hidden = !state.locked;
  ui.test.disabled = !studstashEnabled(app.config);
  ui.reload.addEventListener('click', reload);
  ui.save.addEventListener('click', async () => {
    const url = ui.input.value.trim();
    if (!validAddress(url)) {
      say(t('studstash_address.invalid'), 'error');
      return;
    }
    if (!(await app.pin.require(t('studstash_address.pin_reason')))) return;
    ui.save.disabled = true;
    const result = await saveAddress(url, { pinHeader: app.pin.header, fetchFn });
    ui.save.disabled = false;
    if (!result.ok) {
      if (result.kind === 'pin') app.pin.forget();
      say(result.message, 'error');
      return;
    }
    ui.input.value = url;
    ui.reload.hidden = false;
    say(t(url === '' ? 'studstash_address.saved_none' : 'studstash_address.saved'), 'info');
  });
  ui.test.addEventListener('click', async () => {
    const base = studstashBase(app.config);
    say(t('studstash_live.loading'));
    try {
      const rows = await fetchOwnedRows(base, { fetchFn });
      say(t('studstash_address.test_ok', { base, count: rows.length }), 'info');
    } catch (err) {
      // Studstash answered but has no parts yet: the connection works
      if (err.kind === 'empty') say(t('studstash_address.test_ok', { base, count: 0 }), 'info');
      else say(err.message, 'error');
    }
  });
  return { state };
}
