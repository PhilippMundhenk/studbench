// The parts library in the page: finds a library (the server's first, then one kept in this
// browser), shows the first-run panel when there is none, runs the container's download with
// progress, and opens a complete.zip chosen by the user. The result is app.library.
import { LDrawLoader } from '../vendor/three/LDrawLoader.js';
import { LDrawConditionalLineMaterial } from '../vendor/three/LDrawConditionalLineMaterial.js';
import { createPartLoader, serverSource, zipSource } from './library.js';
import { cachedSource, openPartCache, versionOf } from './part-cache.js';
import { isService } from './mode.js';
import { deleteFile, loadFile, saveFile, LIBRARY_KEY } from './store.js';
import { INDEX_FILE, buildIndex, parseIndex } from './part-index.js';
import { registerParts } from './palette.js';

const INDEX_KEY = 'parts-index';

const THREE_LDRAW = { LDrawLoader, LDrawConditionalLineMaterial };
const MB = 1000 * 1000;

/** "52 of 137 MB" or "52 MB" when the size is not known. */
export function progressText(bytes, total) {
  const done = Math.round(bytes / MB);
  return total > 0 ? `${done} of ${Math.round(total / MB)} MB` : `${done} MB`;
}

const SOURCE_TEXT = {
  server: 'on the server',
  zip: 'in this browser',
};

export function initLibrary(app, { pollMs = 1000, fetchFn = (...args) => globalThis.fetch(...args) } = {}) {
  const $ = (id) => document.getElementById(id);
  const panel = $('library-panel');
  const status = $('library-status');
  const progress = $('library-progress');
  const buttons = [$('library-download'), $('library-open')];
  const root = document.documentElement;

  function say(text, state = 'info') {
    status.textContent = text;
    status.dataset.state = state;
  }

  function busy(on) {
    for (const button of buttons) button.disabled = on;
    progress.hidden = !on;
  }

  /**
   * The palette's list of all parts (#90): the server's studbench-parts.tsv, or made from a complete.zip;
   * kept in the browser per library version (`key`; null: offline, take what is kept).
   */
  async function loadIndex(raw, key) {
    let text = null;
    const kept = await loadFile(INDEX_KEY).catch(() => null);
    if (kept) {
      const all = await kept.text();
      const head = all.slice(0, all.indexOf('\n'));
      if (key === null || head === key) text = all.slice(head.length + 1);
    }
    if (text === null && key !== null) {
      if (raw.list) {
        text = await buildIndex(raw, (done, total) => { app.indexProgress = { done, total }; document.dispatchEvent(new Event('studbench-index-progress')); });
      } else {
        text = await raw.read(INDEX_FILE);
      }
      if (text !== null) await saveFile(INDEX_KEY, new Blob([`${key}\n${text}`])).catch(() => {});
    }
    app.partIndex = text === null ? null : parseIndex(text);
    if (app.partIndex) registerParts(app.partIndex);
    document.dispatchEvent(new Event('studbench-index'));
  }

  async function activate(source, key = `zip ${source.parts}`) {
    const raw = source;
    if (source.kind === 'server') {
      // the server's files are kept in the browser, per library version (#41)
      const config = await source.read('LDConfig.ldr');
      // offline (no answer to the version check) the cache kept from the last visit is used as it is
      const tag = await source.tag().catch(() => null);
      key = tag === null ? null : await versionOf(`${tag}\n${config}`);
      source = cachedSource(source, await openPartCache(key));
    }
    app.library = await createPartLoader(source, THREE_LDRAW);
    document.dispatchEvent(new Event('studbench-library'));
    root.dataset.library = source.kind;
    $('library-state').textContent = SOURCE_TEXT[source.kind];
    $('library-title').textContent = 'Parts library';
    $('library-close').hidden = false;
    panel.hidden = true;
    say('');
    // the list of all parts follows; until then the palette shows its built-in parts
    app.indexReady = loadIndex(raw, key).catch((err) => {
      console.error(err);
      app.partIndex = null;
      app.indexError = err.message;
      document.dispatchEvent(new Event('studbench-index'));
    });
  }

  // errors are always shown in the panel, never swallowed (#95)
  function fail(err) {
    busy(false);
    panel.hidden = false;
    say(err.message, 'error');
    console.error(err);
  }

  let lastProblem = '';
  /** The server's library, or null; `lastProblem` says why not (HTTP status or network error). */
  async function serverLibrary() {
    const url = app.config.ldrawLibraryUrl;
    const source = serverSource(url, fetchFn);
    try {
      if ((await source.read('LDConfig.ldr')) !== null) return source;
      lastProblem = `${url}LDConfig.ldr answered 404 (not found)`;
    } catch (err) {
      lastProblem = `${url}LDConfig.ldr could not be read: ${err.message}`;
    }
    return null;
  }

  /** The download's state from the server; `quiet` when the server has no download (a plain static server). */
  async function downloadState() {
    try {
      const res = await fetchFn('api/ldraw-status', { cache: 'no-store' });
      if (!res.ok) throw new Error(`api/ldraw-status answered ${res.status}`);
      return await res.json();
    } catch (err) {
      throw Object.assign(new Error(`The server's download status could not be read (${err.message}).`), { quiet: true });
    }
  }

  async function poll() {
    const s = await downloadState();
    if (s.state === 'running' || s.state === 'verifying') {
      busy(true);
      if (s.state === 'verifying') {
        progress.removeAttribute('value');
        say('Checking and unpacking the parts library…');
      } else if (s.total > 0) {
        progress.max = s.total;
        progress.value = s.bytes;
        say(`Downloading the parts library: ${progressText(s.bytes, s.total)}`);
      } else {
        progress.removeAttribute('value');
        say(`Downloading the parts library: ${progressText(s.bytes, 0)}`);
      }
      setTimeout(() => poll().catch(fail), pollMs);
      return;
    }
    if (s.state === 'error') throw new Error(s.message);
    if (s.state === 'done') {
      const source = await serverLibrary();
      if (!source) {
        throw new Error(`The download finished, but the parts library cannot be read: ${lastProblem}. `
          + 'Check that a reverse proxy passes ldraw/ on, that the data folder is the mounted one, and STUDBENCH_LDRAW_LIBRARY_URL.');
      }
      busy(false);
      await activate(source);
    }
  }

  async function download() {
    busy(true);
    say('Starting the download…');
    const res = await fetchFn('api/ldraw-download', { method: 'POST', headers: { 'X-Studbench': 'download' } });
    if (res.status === 404 || res.status === 405) {
      throw new Error('This server cannot download the parts library. Open complete.zip instead.');
    }
    if (!res.ok && res.status !== 409) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.error || `The server answered ${res.status}. Open complete.zip instead.`);
    }
    await poll();
  }

  async function openZip(file) {
    busy(true);
    progress.removeAttribute('value');
    say(`Reading ${file.name}…`);
    const source = await zipSource(file);
    await saveFile(LIBRARY_KEY, file);
    navigator.storage?.persist?.().catch(() => {});
    busy(false);
    await activate(source, `zip ${source.parts} ${file.size}`);
  }

  $('library-download').addEventListener('click', () => download().catch(fail));
  $('library-open').addEventListener('click', () => $('library-file').click());
  $('library-file').addEventListener('change', (event) => {
    const [file] = event.target.files;
    event.target.value = '';
    if (file) openZip(file).catch(fail);
  });
  $('library-change').addEventListener('click', () => {
    panel.hidden = false;
    $('library-download').focus();
  });
  $('library-close').addEventListener('click', () => { panel.hidden = true; });

  async function start() {
    const server = await serverLibrary();
    if (server) return activate(server);
    const kept = await loadFile(LIBRARY_KEY).catch(() => null);
    if (kept) {
      try {
        const source = await zipSource(kept);
        return await activate(source, `zip ${source.parts} ${kept.size}`);
      } catch (err) {
        await deleteFile(LIBRARY_KEY);
        say(`The parts library kept in this browser could not be read (${err.message}). Get it again.`, 'error');
      }
    }
    root.dataset.library = 'none';
    panel.hidden = false;
    // a download that is still running (or done) after a reload; a server without the download stays quiet
    if (isService(app.config)) return null; // the service has no download: the operator's library or complete.zip
    return poll().catch((err) => (err.quiet ? null : fail(err)));
  }

  return start().catch(fail);
}
