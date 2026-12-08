// Used vs. owned (#36): the parts the model uses against the parts in the house, from the
// Studstash export (#13) mapped to LDraw numbers and colours through id-map.js (#32). The pure
// functions are tested in node; initUsedOwned wires the panel.
import { ldrawPartNumber, mapLdrawToRebrickable, mapRebrickableToLdraw } from './id-map.js';
import { mocFileName, mocPartsCsv } from './moc-export.js';
import { COLOURS, colourName, partName } from './palette.js';
import { parseOwnedParts } from './owned-parts.js';
import { clearOwned, readOwned, writeOwned } from './model-store.js';
import { idMap } from './exports.js';

const pieces = (n) => (n === 1 ? '1 piece' : `${n} pieces`);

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
        messages.push(`Part ${r.part}: ${pieces(r.quantity)} in ${color === '' ? 'no known colour' : `the colour "${color}"`}, which cannot be matched to an LDraw colour.`);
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
  if (total.used === 0) return 'The model has no parts yet.';
  if (total.missing === 0) return `You own every part: ${pieces(total.used)} used, none missing.`;
  return `Total: ${pieces(total.used)} used, ${total.owned} owned, ${total.missing} missing.`;
}

export function initUsedOwned(app, ui, storage = localStorage) {
  const model = app.editor.model;
  let state = null; // { name, owned, messages }
  let current = null;
  let timer = 0;
  const say = (text, kind = 'info') => {
    ui.status.textContent = text;
    ui.status.dataset.state = kind;
  };
  const label = (map, code) => (COLOURS.some((c) => c.code === code) ? colourName(code) : map.colorName(map.rebrickableColor(code)) ?? colourName(code));

  async function render() {
    ui.intro.hidden = state !== null;
    ui.table.hidden = state === null;
    ui.forget.hidden = state === null;
    ui.exportMissing.disabled = true;
    ui.notes.hidden = !state || state.messages.length === 0;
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
    ui.notesList.replaceChildren(...state.messages.slice(0, 40).map((t) => Object.assign(document.createElement('li'), { textContent: t })));
  }
  const later = () => {
    clearTimeout(timer);
    timer = setTimeout(() => { if (!ui.panel.hidden) render().catch((err) => say(err.message, 'error')); }, 100);
  };
  model.subscribe(later);

  async function load(name, text) {
    const rows = parseOwnedParts(text);
    const { owned, messages } = ownedFromRows(await idMap(), rows);
    state = { name, owned, messages };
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
  ui.file.addEventListener('change', async (event) => {
    const [file] = event.target.files;
    event.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const lines = await load(file.name, text);
      const err = writeOwned(storage, file.name, text);
      await render();
      say(err || `Read ${lines} lines from ${file.name}${state.messages.length ? `; ${state.messages.length} could not be matched` : ''}.`, err ? 'error' : 'info');
    } catch (err) {
      say(`${file.name}: ${err.message}`, 'error');
    }
  });
  ui.forget.addEventListener('click', async () => {
    clearOwned(storage);
    state = null;
    await render();
    say('The owned parts are forgotten.');
    ui.import.focus();
  });
  ui.exportMissing.addEventListener('click', async () => {
    try {
      const result = missingCsv(await idMap(), current.rows, ui.name.value);
      app.files.download(result.csv, result.fileName, 'text/csv');
      say(`Saved ${result.fileName}.${result.messages.length ? ` ${result.messages.join(' ')}` : ''}`, result.messages.length ? 'error' : 'info');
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
