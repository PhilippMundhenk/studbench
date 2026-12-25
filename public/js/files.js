// Files in the page: New, Open (picker and drag and drop), Save as .ldr or .mpd, the models kept
// in this browser, and the autosave of the current model. The LDraw text itself is ldraw-io.js.
// A model opened by a link (`?open=`, open-link.js, #146) keeps where it came from (`source`) and its
// credit (credit.js) shows in the menu and in the report after opening.
import { licenceLinks } from './credit.js';
import { isChanged, ldrFileName, parseLdraw, rebase, writeLdr, writeMpd } from './ldraw-io.js';
import { decodeText, normaliseDialect, refusedFormat } from './studio-import.js';
import { deleteModel, freeName, listModels, loadModel, readAuthor, readCurrent, saveModel, writeAuthor, writeCurrent } from './model-store.js';
import { t } from './i18n.js';

export const MAX_FILE_BYTES = 20 * 1000 * 1000;
const SHOWN = 40;

/** One line per problem, grouped by part and reason: "3 × 3001s01.dat: reason". */
export function problemLines(skipped) {
  const groups = new Map();
  for (const s of skipped) {
    const k = `${s.part}\u0000${s.reason}`;
    const g = groups.get(k) ?? { ...s, count: 0 };
    g.count += 1;
    groups.set(k, g);
  }
  return [...groups.values()].map((g) => {
    const part = g.part || t('files.a_line');
    if (g.count > 1) return t('files.problem_times', { part, count: g.count, reason: g.reason });
    return g.line ? t('files.problem_line', { part, line: g.line, reason: g.reason }) : t('files.problem', { part, reason: g.reason });
  });
}

export function initFiles(app, ui, storage = localStorage) {
  const editor = app.editor;
  const model = editor.model;
  const root = document.documentElement;
  let restored = false;
  let restoreRun = null; // the running or finished restore() (open-link.js waits for it)
  let held = false; // "build it yourself" (#146) builds in the model: the autosave keeps the real one
  let timer = 0;

  const say = (text, kind = 'info') => {
    ui.status.textContent = text;
    ui.status.dataset.state = kind;
  };
  // the file an opened model came from (ldraw-io.js): its header lines, licence and embedded files are kept
  // when it is saved, and a changed model says that it was modified (#149); null for a model made here
  let origin = null;
  const meta = () => ({ name: ui.name.value.trim(), author: ui.author.value.trim(), baseplate: app.baseplate?.value ?? null, origin });
  // what is kept in the browser: an .mpd when the model has groups, so they come back (#38), or was one
  const keptText = () => (model.groups.length || origin?.mpd ? writeMpd : writeLdr)(model.parts, meta());
  /** Links to the licence texts and to where the model came from (#146): [] when there are none. */
  function creditLinks() {
    const link = (text, href) => Object.assign(document.createElement('a'), { textContent: text, href, target: '_blank', rel: 'noopener' });
    const nodes = [];
    const licences = licenceLinks(origin?.licence);
    if (licences.length) nodes.push(` ${t('files.licence_texts')} `, ...licences.flatMap((l, i) => [...(i ? [', '] : []), link(l.name, l.url)]), '.');
    if (origin?.source) nodes.push(` ${t('files.source')} `, link(new URL(origin.source).host, origin.source), '.');
    return nodes;
  }
  /** The model's info in the menu: whose model it is and under which licence. */
  function showOrigin() {
    ui.origin.hidden = !origin;
    if (!origin) {
      ui.origin.textContent = '';
      return;
    }
    ui.origin.replaceChildren(t('files.origin', { author: origin.author || t('files.not_stated'), licence: origin.licence || t('files.not_stated') }), ...creditLinks());
  }
  const setOrigin = (next) => {
    origin = next;
    showOrigin();
  };

  // ---- autosave of the current model ----
  // data-autosave on <html> is "pending" from a change until it is written, then "saved" (tests wait for it)
  const mark = (state) => { document.documentElement.dataset.autosave = state; };
  function saveCurrent() {
    clearTimeout(timer);
    if (!restored || held) return;
    const err = writeCurrent(storage, ui.name.value.trim(), keptText());
    if (err) say(err, 'error');
    mark('saved');
  }
  const later = () => {
    mark('pending');
    clearTimeout(timer);
    timer = setTimeout(saveCurrent, 250);
  };
  model.subscribe(later);
  app.baseplate?.onChange(later); // the baseplate belongs to the model (#96)
  ui.name.addEventListener('input', later);
  ui.author.value = readAuthor(storage);
  ui.author.addEventListener('change', () => writeAuthor(storage, ui.author.value.trim()));

  // ---- the list of models kept in this browser ----
  function showList(select = '') {
    const names = listModels(storage);
    ui.list.replaceChildren(...names.map((n) => new Option(n, n)));
    ui.list.value = select;
    const none = names.length === 0;
    ui.open.disabled = none;
    ui.remove.disabled = none;
    ui.listHint.hidden = !none;
  }

  // ---- report of a file that was opened ----
  /**
   * `missing`: parts the library does not have, so the report offers the library download (#146);
   * `credit`: the opened model's author and licence with links (a model opened by a link).
   */
  function report(title, lines, { missing = 0, credit = false } = {}) {
    const credited = credit && Boolean(origin);
    ui.report.hidden = lines.length === 0 && !credited;
    if (ui.reportLibrary) ui.reportLibrary.hidden = missing === 0;
    if (ui.reportCredit) {
      ui.reportCredit.hidden = !credited;
      if (credited) ui.reportCredit.replaceChildren(t('exports.model_credit', { author: origin.author || t('files.not_stated'), licence: origin.licence || t('files.not_stated') }), ...creditLinks());
    }
    if (ui.report.hidden) return;
    ui.reportTitle.textContent = title;
    const shown = lines.slice(0, SHOWN).map((text) => Object.assign(document.createElement('li'), { textContent: text }));
    if (lines.length > SHOWN) shown.push(Object.assign(document.createElement('li'), { textContent: t('files.and_more', { count: lines.length - SHOWN }) }));
    ui.reportList.replaceChildren(...shown);
    ui.reportClose.focus();
  }

  /**
   * Replaces the model by the LDraw text; parts the library does not have are reported. `live` (#147):
   * a new version of the open model from the shared folder, shown without a question, keeping the view.
   */
  async function openText(text, fallbackName, { imported = false, live = false, asked = false, source = '' } = {}) {
    if (!live && !asked && model.size > 0 && app.profiles?.kids && !(await app.ask({ title: t('files.open_replace_title'), text: t('files.open_replace_text'), ok: t('files.open_ok'), cancel: t('ask.cancel'), icon: 'folder-open', picture: await app.snapshot?.() }))) return false;
    if (!app.library) {
      say(t('files.library_first'), 'error');
      return false;
    }
    const dialect = imported ? normaliseDialect(text) : { text, source: '', notes: [] };
    const parsed = parseLdraw(dialect.text);
    const problems = [...parsed.skipped];
    const missing = new Map();
    let notInLibrary = 0;
    const good = [];
    for (const p of parsed.parts) {
      const k = `${p.part} ${p.colour}`;
      if (!missing.has(k)) {
        missing.set(k, await app.library.loadPart(p.part, p.colour).then(() => '', (err) => err.message));
      }
      if (missing.get(k)) notInLibrary += 1;
      if (missing.get(k)) problems.push({ line: 0, part: p.part, reason: dialect.source ? t('files.not_in_library_source', { source: dialect.source }) : t('files.not_in_library') });
      else good.push(p);
    }
    const wasRestored = restored;
    restored = false; // one autosave after the whole file, not one per part
    model.clear();
    for (const p of good) {
      try {
        model.add(p);
      } catch (err) {
        problems.push({ line: 0, part: p.part, reason: err.message });
      }
    }
    restored = wasRestored;
    app.baseplate?.set(parsed.baseplate ?? app.baseplate.defaults, { emit: false }); // the file's plate, or the default (#96)
    ui.name.value = parsed.name || fallbackName;
    // a model made here (our header, this author, no licence or history of its own) is written as before;
    // anybody else's keeps its header
    const mine = !parsed.origin || (parsed.origin.own && !parsed.origin.licence && !parsed.origin.history
      && ['', 'Unknown', ui.author.value.trim()].includes(parsed.author));
    if (mine && parsed.author && !ui.author.value) ui.author.value = parsed.author;
    setOrigin(mine ? null : rebase(parsed.origin, model.parts, meta())); // unchanged: what could be placed
    if (origin && source) {
      origin.source = source; // where it came from (#146): the credit links there
      showOrigin();
    }
    if (origin && dialect.text !== text) {
      // the file's own bytes when only its line endings were smoothed; a real conversion (colours, decimal
      // commas, other programs' metas) is a change of the author's work and says so when saved
      if (dialect.text === String(text).replace(/^\u{FEFF}/u, '').split(/\r\n|\r|\n/).join('\n')) origin.text = text;
      else origin.signature = '';
    }
    saveCurrent();
    await editor.drawn();
    if (!live) app.view.resetView(); // the camera shows the model it opened (#63)
    app.view.render();
    if (live) {
      say(t('live_reload.reloaded', { name: ui.name.value, count: model.size }));
      return true;
    }
    const total = parsed.parts.length + parsed.skipped.length;
    say(model.size === 0 && total === 0
      ? t('files.no_parts', { name: ui.name.value || t('files.the_file') })
      : t(problems.length ? 'files.opened_some_left_out' : 'files.opened', { name: ui.name.value, count: model.size }), problems.length ? 'error' : 'info');
    const lines = [...dialect.notes, ...problemLines(problems)];
    if (notInLibrary) lines.unshift(t('files.missing_parts', { count: notInLibrary }));
    report(problems.length ? t('files.left_out_title', { name: ui.name.value }) : t('files.about_title', { name: ui.name.value }), lines, { missing: notInLibrary, credit: Boolean(source) });
    return true;
  }

  async function openFile(file) {
    app.shared?.unlock();
    if (file.size > MAX_FILE_BYTES) {
      say(t('files.too_large', { name: file.name, mb: MAX_FILE_BYTES / 1e6 }), 'error');
      return;
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const refused = refusedFormat(file.name, bytes);
    if (refused) {
      say(refused, 'error');
      return;
    }
    await openText(decodeText(bytes), file.name.replace(/\.(ldr|mpd|dat)$/i, ''), { imported: true });
  }

  function download(text, fileName, type = 'text/plain') {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = Object.assign(document.createElement('a'), { href: url, download: fileName });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    say(t('files.saved', { name: fileName }));
  }

  ui.saveLdr.addEventListener('click', () => {
    download(writeLdr(model.parts, meta()), ldrFileName(ui.name.value));
    if (origin?.blocks.length) say(t('files.saved_ldr_one_file', { name: ldrFileName(ui.name.value) }));
    else if (model.groups.length) say(t('files.saved_ldr_no_groups', { name: ldrFileName(ui.name.value) }));
  });
  ui.saveMpd.addEventListener('click', () => download(writeMpd(model.parts, meta()), ldrFileName(ui.name.value, 'mpd')));
  ui.openFile.addEventListener('click', () => ui.file.click());
  ui.file.addEventListener('change', (event) => {
    const [file] = event.target.files;
    event.target.value = '';
    if (file) openFile(file).catch((err) => say(err.message, 'error'));
  });
  ui.newModel.addEventListener('click', async () => {
    if (model.size > 0 && !(await app.ask({ title: t('files.new_title'), text: t('files.new_text', { count: model.size }), ok: t('files.new_ok'), cancel: t('ask.cancel'), icon: 'file-plus', picture: await app.snapshot?.(), danger: true }))) return;
    model.clear();
    setOrigin(null);
    app.shared?.unlock();
    app.baseplate?.set(app.baseplate.defaults, { emit: false });
    ui.name.value = '';
    ui.report.hidden = true;
    say(t('files.new_model'));
    saveCurrent();
  });
  ui.reportClose.addEventListener('click', () => { ui.report.hidden = true; });
  // parts that are not in the library (#146): a newer or complete library may have them
  ui.reportLibrary?.addEventListener('click', () => {
    ui.report.hidden = true;
    document.getElementById('library-change')?.click();
  });

  const shared = () => app.shared?.state === 'on';
  const configured = () => (app.shared?.state ?? 'off') !== 'off';
  const since = (secs) => (secs ? t('files.since', { time: new Date(secs * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }) : '');

  /** Opens a kept model and marks it as being edited here; when another device has it, a copy opens. */
  async function openKept(name) {
    const ldr = loadModel(storage, name);
    if (!ldr) return false;
    const r = shared() ? await app.shared.lock(app.profiles.active.id, name) : { refused: false };
    if (!(await openText(ldr, name))) return false;
    if (r.refused) ui.name.value = freeName(listModels(storage), `${name} copy`);
    if (r.refused) say(t('files.busy_copy', { name, since: since(r.since) }), 'error');
    return true;
  }

  /** Keeps the current model in this browser (and the shared folder), with a thumbnail of the view (#43). */
  async function keepCurrent() {
    const name = ui.name.value.trim() || t('files.untitled_model');
    ui.name.value = name;
    if (shared()) {
      const r = await app.shared.lock(app.profiles.active.id, name);
      if (r.refused) {
        say(t('files.busy_keep', { name, since: since(r.since) }), 'error');
        return false;
      }
    }
    const err = saveModel(storage, name, keptText());
    if (!err) await app.gallery?.thumb(name);
    const sent = !err && configured() ? await app.shared.flush() : true;
    say(err || (configured() ? (sent ? t('files.kept_shared', { name }) : t('files.kept_browser_pending', { name })) : t('files.kept_browser', { name })), err ? 'error' : 'info');
    showList(name);
    app.gallery?.render();
    return !err;
  }
  ui.keep.addEventListener('click', () => { keepCurrent(); });
  ui.open.addEventListener('click', () => {
    const name = ui.list.value;
    if (name) openKept(name).catch((err) => say(err.message, 'error'));
  });
  ui.remove.addEventListener('click', async () => {
    const name = ui.list.value;
    if (!name || !(await app.ask({ title: t('files.remove_title', { name }), text: t('files.file_stays'), ok: t('files.remove_ok'), cancel: t('ask.cancel'), icon: 'trash-2', danger: true }))) return;
    deleteModel(storage, name);
    say(t('files.removed', { name }));
    showList();
  });
  showList();

  // drag and drop of a file onto the work area
  const area = ui.dropArea;
  area.addEventListener('dragover', (event) => {
    if (event.dataTransfer?.types?.includes('Files')) event.preventDefault();
  });
  area.addEventListener('drop', (event) => {
    const [file] = event.dataTransfer?.files ?? [];
    if (!file) return;
    event.preventDefault();
    openFile(file).catch((err) => say(err.message, 'error'));
  });

  // the model open last comes back once the parts library is there
  function restore() {
    if (restored) return restoreRun ?? Promise.resolve();
    const current = readCurrent(storage);
    if (!current) {
      restored = true;
      return Promise.resolve();
    }
    if (!app.library) return Promise.resolve();
    restored = true;
    restoreRun = (async () => {
      await openText(current.ldr, current.name);
      ui.name.value = current.name;
      if (origin) rebase(origin, model.parts, meta());
    })();
    return restoreRun;
  }
  new MutationObserver(() => restore().catch((err) => say(err.message, 'error'))).observe(root, { attributes: true, attributeFilter: ['data-library'] });
  restore().catch((err) => say(err.message, 'error'));

  /** Another profile: its current model and list replace what is shown (the old one was saved by the caller). */
  async function reload() {
    clearTimeout(timer);
    restored = false;
    restoreRun = null;
    app.shared?.unlock();
    model.clear();
    setOrigin(null);
    ui.name.value = '';
    ui.report.hidden = true;
    showList();
    await restore();
  }

  /** True when the model is kept in this browser as it is now (nothing would be lost by opening another, #146). */
  function isSaved() {
    const name = ui.name.value.trim();
    return listModels(storage).includes(name) && loadModel(storage, name) === keptText();
  }

  /**
   * "Build it yourself" (#146): `hold()` stops the autosave and returns the model as it is ({ text, name,
   * origin }); `release(snapshot)` puts that model back, with its origin as it was, and saves again.
   */
  function hold() {
    const snapshot = { text: keptText(), name: ui.name.value, origin };
    held = true;
    clearTimeout(timer);
    return snapshot;
  }
  async function release(snapshot) {
    held = false;
    if (!snapshot) return;
    await openText(snapshot.text, snapshot.name, { live: true });
    ui.name.value = snapshot.name;
    setOrigin(snapshot.origin);
    saveCurrent();
  }

  return {
    openText, openKept, restore, reload, keepCurrent, showList, saveCurrent, download, report, say, isSaved, hold, release,
    get held() { return held; },
    /**
     * Whose model this is (#149), or null for a model made here: { author, licence, changed, modified } where
     * `changed` is since it was opened and `modified` since its author made it (its history says so too).
     */
    get origin() {
      if (!origin) return null;
      const changed = isChanged(origin, model.parts, meta());
      return { author: origin.author, licence: origin.licence, changed, modified: changed || origin.modified };
    },
  };
}
