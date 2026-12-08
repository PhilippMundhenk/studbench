// Used vs. owned (#36): the parts the model uses against the parts in the house, from the
// Studstash export (#13) mapped to LDraw numbers and colours through id-map.js (#32). The pure
// functions are tested in node; initUsedOwned wires the panel.
import { ldrawPartNumber, mapLdrawToRebrickable, mapRebrickableToLdraw } from './id-map.js';
import { mocFileName, mocPartsCsv } from './moc-export.js';
import { COLOURS, colourName, partName } from './palette.js';
import { parseOwnedParts } from './owned-parts.js';
import { clearOwned, readOwned, writeOwned } from './model-store.js';
import { idMap } from './exports.js';
import { proposeSubstitutes } from './owned-limits.js';
import { t } from './i18n.js';

const pieces = (n) => (n === 1 ? t('used_owned.piece_one') : t('used_owned.piece_other', { count: n }));

/**
 * The owned counts of an export, per LDraw part number and colour code (key `3001|4`).
 * Rows whose colour is a name (BrickLink) are matched by name; what cannot be matched is
 * returned in `messages`, in plain words.
 */
export function ownedFromRows(map, rows) {
  const messages = [];
  const ready = [];
  for (const r of rows) {
    let color = r.color;
    if (!/^\d+$/.test(color)) {
      const id = color === '' ? null : map.colorIdByName(color);
      if (id === null) {
        messages.push(color === ''
          ? t('used_owned.no_known_colour', { part: r.part, pieces: pieces(r.quantity) })
          : t('used_owned.unknown_colour', { part: r.part, pieces: pieces(r.quantity), colour: color }));
        continue;
      }
      color = String(id);
    }
    ready.push({ ...r, color });
  }
  const mapped = mapRebrickableToLdraw(map, ready);
  const owned = new Map();
  for (const m of mapped.rows) owned.set(`${m.part}|${m.color}`, (owned.get(`${m.part}|${m.color}`) ?? 0) + m.quantity);
  return { owned, messages: [...messages, ...mapped.messages] };
}

/**
 * Used, owned and missing per part and colour, and the total.
 * @param {Map<string, number>} owned from ownedFromRows
 * @param {{part: string, colour: number, count: number}[]} inventory from Model.inventory()
 */
export function compareUsage(owned, inventory) {
  const collate = (a, b) => a.localeCompare(b, 'en', { numeric: true });
  const rows = inventory.map((e) => {
    const part = ldrawPartNumber(e.part);
    const have = owned.get(`${part}|${e.colour}`) ?? 0;
    return { part, file: e.part, colour: e.colour, used: e.count, owned: have, missing: Math.max(0, e.count - have) };
  }).sort((a, b) => collate(a.part, b.part) || a.colour - b.colour);
  const total = { used: 0, owned: 0, missing: 0 };
  for (const r of rows) {
    total.used += r.used;
    total.owned += r.used - r.missing;
    total.missing += r.missing;
  }
  return { rows, total };
}

/** The missing parts as Rebrickable CSV (a wanted list), with plain-words messages for what cannot be mapped. */
export function missingCsv(map, rows, modelName) {
  const missing = rows.filter((r) => r.missing > 0).map((r) => ({ part: r.part, color: r.colour, count: r.missing }));
  const { parts, messages } = mapLdrawToRebrickable(map, missing);
  return { csv: mocPartsCsv(parts), fileName: mocFileName(modelName).replace(/-parts\.csv$/, '-missing.csv'), messages };
}

/** The sentence under the table. */
export function totalText(total) {
  if (total.used === 0) return t('used_owned.no_parts');
  if (total.missing === 0) return t('used_owned.own_all', { used: pieces(total.used) });
  return t('used_owned.total', { used: pieces(total.used), owned: total.owned, missing: total.missing });
}

export function initUsedOwned(app, ui, storage = localStorage) {
  const model = app.editor.model;
  let state = null; // { name, owned, messages }
  let current = null;
  let substitutes = { changes: [], unresolved: [] };
  let timer = 0;
  const say = (text, kind = 'info') => {
    ui.status.textContent = text;
    ui.status.dataset.state = kind;
  };
  // the palette reads the owned counts from here (strict mode, #39)
  app.owned = { get counts() { return state?.owned ?? null; } };
  const changed = () => document.dispatchEvent(new CustomEvent('studbench-owned'));
  const label = (map, code) => (COLOURS.some((c) => c.code === code) ? colourName(code) : map.colorName(map.rebrickableColor(code)) ?? colourName(code));

  async function render() {
    ui.intro.hidden = state !== null;
    ui.table.hidden = state === null;
    ui.forget.hidden = state === null;
    ui.exportMissing.disabled = true;
    ui.notes.hidden = !state || state.messages.length === 0;
    ui.subs.hidden = true;
    if (!state) {
      ui.rows.replaceChildren();
      ui.total.textContent = '';
      return;
    }
    const map = await idMap();
    current = compareUsage(state.owned, model.inventory());
    ui.rows.replaceChildren(...current.rows.map((r) => {
      const tr = document.createElement('tr');
      if (r.missing > 0) tr.className = 'short';
      const cells = [`${partName(r.file)} (${r.part})`, label(map, r.colour), r.used, r.owned, r.missing];
      cells.forEach((text, i) => {
        const td = document.createElement('td');
        td.textContent = String(text);
        if (i > 1) td.className = 'num';
        tr.append(td);
      });
      return tr;
    }));
    ui.total.textContent = totalText(current.total);
    ui.exportMissing.disabled = current.total.missing === 0;
    substitutes = proposeSubstitutes(state.owned, model.inventory());
    ui.subs.hidden = substitutes.changes.length === 0 && substitutes.unresolved.length === 0;
    ui.subsApply.hidden = substitutes.changes.length === 0;
    ui.subsList.replaceChildren(...substitutes.changes.map((c) => Object.assign(document.createElement('li'), {
      textContent: t('used_owned.substitute', { count: c.count, part: partName(c.file), number: c.part, to: label(map, c.to), from: label(map, c.from) }),
    })));
    const rest = substitutes.unresolved.reduce((n, u) => n + u.count, 0);
    ui.subsRest.textContent = rest ? t(rest === 1 ? 'used_owned.rest_one' : 'used_owned.rest_other', { pieces: pieces(rest) }) : '';
    ui.notesList.replaceChildren(...state.messages.slice(0, 40).map((note) => Object.assign(document.createElement('li'), { textContent: note })));
  }
  const later = () => {
    clearTimeout(timer);
    timer = setTimeout(() => { if (!ui.panel.hidden) render().catch((err) => say(err.message, 'error')); }, 100);
  };
  model.subscribe(later);

  // the parts get the nearest colour you own, one undo step each
  ui.subsApply.addEventListener('click', async () => {
    let n = 0;
    for (const c of substitutes.changes) {
      const ids = model.parts.filter((p) => p.part === c.file && p.colour === c.from).slice(-c.count);
      for (const p of ids) { model.update(p.id, { colour: c.to }); n += 1; }
    }
    say(n === 1 ? t('used_owned.applied_one') : t('used_owned.applied_other', { count: n }));
    await render();
  });

  async function load(name, text) {
    const rows = parseOwnedParts(text);
    const { owned, messages } = ownedFromRows(await idMap(), rows);
    state = { name, owned, messages };
    changed();
    return rows.length;
  }

  ui.open.addEventListener('click', async () => {
    ui.panel.hidden = false;
    say('');
    await render().catch((err) => say(err.message, 'error'));
    (state ? ui.close : ui.import).focus();
  });
  ui.close.addEventListener('click', () => {
    ui.panel.hidden = true;
    ui.open.focus();
  });
  ui.import.addEventListener('click', () => ui.file.click());
  /** Takes an export (a file or Studstash by address, #97): reads, keeps it in the browser and redraws. */
  async function set(name, text) {
    const lines = await load(name, text);
    const error = writeOwned(storage, name, text);
    await render();
    return { lines, error, unmatched: state.messages.length };
  }
  app.usedOwned = { set };
  ui.file.addEventListener('change', async (event) => {
    const [file] = event.target.files;
    event.target.value = '';
    if (!file) return;
    try {
      const { lines, error, unmatched } = await set(file.name, await file.text());
      say(error || (unmatched ? t('used_owned.read_lines_unmatched', { lines, file: file.name, unmatched }) : t('used_owned.read_lines', { lines, file: file.name })), error ? 'error' : 'info');
    } catch (err) {
      say(t('used_owned.file_error', { file: file.name, error: err.message }), 'error');
    }
  });
  ui.forget.addEventListener('click', async () => {
    clearOwned(storage);
    state = null;
    changed();
    await render();
    say(t('used_owned.forgotten'));
    ui.import.focus();
  });
  ui.exportMissing.addEventListener('click', async () => {
    try {
      const result = missingCsv(await idMap(), current.rows, ui.name.value);
      app.files.download(result.csv, result.fileName, 'text/csv');
      say(result.messages.length ? t('used_owned.saved_notes', { file: result.fileName, notes: result.messages.join(' ') }) : t('used_owned.saved', { file: result.fileName }), result.messages.length ? 'error' : 'info');
    } catch (err) {
      say(err.message, 'error');
    }
  });

  // the export imported earlier comes back after a reload
  const kept = readOwned(storage);
  if (kept) {
    load(kept.name, kept.text).then(render).catch(() => clearOwned(storage));
  }
}
