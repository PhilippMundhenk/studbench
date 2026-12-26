// Opening a model by a link (#146): `<studbench>/?open=<address of an .ldr or .mpd>`. Studstash links its
// sets' models (the LDraw OMR files a user imported, Studstash ADR 0009) this way; its file endpoint answers
// with CORS headers for the Studbench addresses it allows.
//
// Which addresses may be opened follows the page's Content-Security-Policy, which only lets the page
// connect to itself and to the Studstash of `studstashUrl` (tools/serve.js, docker/entrypoint.sh):
// - home mode: the page's own address and the origin of the Studstash address. That is the one the server
//   has now (api/studstash-url, #185: saved in the page's settings, it also rewrites the page's CSP), else
//   `studstashUrl` of config.json;
// - service mode (#111): the page's own address only. A public service promises not to connect anywhere
//   else (docs/SERVICE.md), and it runs behind https, where a browser refuses http addresses anyway.
// An https page cannot load an http address (mixed content): that is said in plain words before trying.
// Everything that can go wrong (CORS, a refusal, a missing model, a file too large) ends in a plain-words
// message. The address leaves the address bar, so a reload shows the model kept in the browser.
import { isService } from './mode.js';
import { loadAddress } from './studstash-address.js';
import { safeUrl } from './config.js';
import { t } from './i18n.js';

export const PARAM = 'open';
const MAX_SHOWN = 120;

const short = (text) => (text.length > MAX_SHOWN ? `${text.slice(0, MAX_SHOWN)}…` : text);

/**
 * What the page address asks for: null (no `open`), { error } (a message in plain words), or
 * { url, host } for an address that may be opened.
 */
export function openRequest(href, config) {
  const page = new URL(href);
  const raw = page.searchParams.get(PARAM);
  if (raw === null) return null;
  if (!raw.trim()) return { error: t('open_link.empty') };
  let url;
  try {
    url = new URL(raw.trim(), page);
  } catch {
    return { error: t('open_link.bad_address', { address: short(raw) }) };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { error: t('open_link.not_web', { address: short(raw) }) };
  const host = url.host;
  if (isService(config)) {
    if (url.origin !== page.origin) return { error: t('open_link.service_own_only', { host }) };
  } else {
    const studstash = safeUrl(config?.studstashUrl);
    const allowed = [page.origin, ...(studstash ? [new URL(studstash).origin] : [])];
    if (!allowed.includes(url.origin)) {
      return { error: studstash ? t('open_link.not_allowed', { host, studstash: new URL(studstash).host }) : t('open_link.not_allowed_none', { host }) };
    }
  }
  if (page.protocol === 'https:' && url.protocol === 'http:') return { error: t('open_link.mixed', { host }) };
  return { url: url.href, host };
}

/** The file name a server gives (Content-Disposition, when it may be read), else the address's last part, else ''. */
export function fileNameOf(headers, url) {
  const disposition = headers?.get?.('Content-Disposition') ?? '';
  const named = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(disposition)?.[1];
  if (named) {
    try {
      return decodeURIComponent(named).trim();
    } catch {
      return named.trim();
    }
  }
  const last = decodeURIComponent(new URL(url).pathname.split('/').pop() ?? '');
  return /\.(ldr|mpd)$/i.test(last) ? last : '';
}

/**
 * Fetches the file of a request (openRequest). Resolves { bytes, name }; rejects with a plain-words Error.
 * A browser hides why a cross-origin request failed (CORS, a refusal without CORS headers, no answer),
 * so that message names the likely causes.
 */
export async function fetchModel(request, { fetchFn = (...args) => globalThis.fetch(...args), max = Infinity } = {}) {
  const { url, host } = request;
  let res;
  try {
    res = await fetchFn(url, { cache: 'no-store', credentials: 'omit' });
  } catch {
    throw new Error(t('open_link.unreachable', { host }));
  }
  if (res.status === 403) throw new Error(t('open_link.refused', { host }));
  if (res.status === 404) throw new Error(t('open_link.not_found', { host }));
  if (!res.ok) throw new Error(t('open_link.http_error', { host, status: res.status }));
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.length > max) throw new Error(t('open_link.too_large', { host, mb: Math.round(max / 1e6) }));
  if (bytes.length === 0) throw new Error(t('open_link.empty_file', { host }));
  return { bytes, name: fileNameOf(res.headers, url) };
}

/** The address without `open`, for the address bar. */
export function withoutOpen(href) {
  const url = new URL(href);
  url.searchParams.delete(PARAM);
  return `${url.pathname}${url.search}${url.hash}`;
}

/**
 * The settings with the Studstash address the server has now (#185): an address saved in the page since
 * config.json was read counts; without the server's setting (a plain static host) config.json's. Never in
 * the service mode, which has no Studstash.
 */
export async function currentConfig(config, address = () => loadAddress()) {
  if (isService(config)) return config;
  const state = await address();
  return state ? { ...config, studstashUrl: state.url } : config;
}

/** Resolves once the parts library is there (library-panel.js sends `studbench-library`). */
const libraryReady = (app, doc) => (app.library ? Promise.resolve() : new Promise((done) => doc.addEventListener('studbench-library', () => done(), { once: true })));

/**
 * Opens the model the page address names (main.js calls it once). It is fetched at once; it opens when the
 * parts library is there and the model kept in the browser is back, after asking when that one would be
 * lost. Resolves 'opened', 'kept' (the user said no), 'failed' or null (no `open` in the address).
 */
export async function initOpenLink(app, { href = location.href, history = window.history, doc = document, fetchFn, max = Infinity, decode, address } = {}) {
  if (new URL(href).searchParams.get(PARAM) === null) return null;
  const request = openRequest(href, await currentConfig(app.config, address));
  history.replaceState(history.state, '', withoutOpen(href));
  const files = app.files;
  const fail = async (message) => {
    // the model kept in the browser comes back with its own "Opened …" line, which would cover the message
    // (#230): with the library it is restored first; without it, it comes back when the library is there,
    // and the message is said again after it
    if (app.library) await files.restore();
    else libraryReady(app, doc).then(() => files.restore()).then(() => files.say(message, 'error'), () => files.say(message, 'error'));
    files.say(message, 'error');
    files.report(t('open_link.failed_title'), [message]);
    return 'failed';
  };
  if (request.error) return fail(request.error);
  files.say(t('open_link.loading', { host: request.host }));
  let file;
  try {
    file = await fetchModel(request, { fetchFn, max });
  } catch (err) {
    return fail(err.message);
  }
  if (!app.library) files.say(t('open_link.library_first', { host: request.host }));
  await libraryReady(app, doc);
  await files.restore();
  const model = app.editor.model;
  if (model.size > 0 && !files.isSaved() && !(await app.ask({
    title: t('open_link.replace_title'), text: t('open_link.replace_text', { name: doc.getElementById('model-name')?.value.trim() || t('files.untitled_model') }),
    ok: t('files.open_ok'), cancel: t('ask.cancel'), icon: 'folder-open', picture: await app.snapshot?.(),
  }))) {
    files.say(t('open_link.kept'));
    return 'kept';
  }
  const text = decode ? decode(file.bytes) : new TextDecoder().decode(file.bytes);
  const opened = await files.openText(text, file.name.replace(/\.(ldr|mpd)$/i, '') || t('open_link.default_name'), { imported: true, asked: true, source: request.url });
  return opened ? 'opened' : 'failed';
}
