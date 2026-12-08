// Models kept in the browser (localStorage), as LDraw text: the current model, so a reload loses
// nothing, the author's name, and a named list ("Models in this browser"). The container keeps no
// models: its only server code is the parts library download (ADR 0002), and a writable
// endpoint without a login would let anyone on the network fill the data folder. Files on disk
// are the exchange format (.ldr / .mpd).
const CURRENT = 'studbench.current';
const LIST = 'studbench.models';
const AUTHOR = 'studbench.author';
const OWNED = 'studbench.owned';
const THUMBS = 'studbench.thumbs';
export const MAX_THUMB = 40000; // characters of a thumbnail's data URL

function readJson(storage, key, fallback) {
  try {
    const value = JSON.parse(storage.getItem(key));
    return value && typeof value === 'object' ? value : fallback;
  } catch {
    return fallback;
  }
}

/** { name, ldr } of the model that was open last, or null. */
export function readCurrent(storage) {
  const v = readJson(storage, CURRENT, null);
  return v && typeof v.ldr === 'string' ? { name: String(v.name ?? ''), ldr: v.ldr } : null;
}

/** Returns an error text when the browser refuses (storage full or off), else ''. */
function write(storage, key, value) {
  try {
    storage.setItem(key, value);
    return '';
  } catch {
    return 'This browser would not keep the model (its storage is full or switched off). Save it as a file.';
  }
}

export const writeCurrent = (storage, name, ldr) => write(storage, CURRENT, JSON.stringify({ name, ldr }));

export const readAuthor = (storage) => storage.getItem(AUTHOR) ?? '';
export const writeAuthor = (storage, author) => write(storage, AUTHOR, author);

/** Names of the kept models, sorted. */
export function listModels(storage) {
  return Object.keys(readJson(storage, LIST, {})).sort((a, b) => a.localeCompare(b));
}

export function loadModel(storage, name) {
  const ldr = readJson(storage, LIST, {})[name];
  return typeof ldr === 'string' ? ldr : null;
}

export function saveModel(storage, name, ldr) {
  const all = readJson(storage, LIST, {});
  all[name] = ldr;
  return write(storage, LIST, JSON.stringify(all));
}

export function deleteModel(storage, name) {
  const all = readJson(storage, LIST, {});
  delete all[name];
  const thumbs = readJson(storage, THUMBS, {});
  if (name in thumbs) {
    delete thumbs[name];
    write(storage, THUMBS, JSON.stringify(thumbs));
  }
  return write(storage, LIST, JSON.stringify(all));
}

/** Thumbnails of the kept models (#43): { name: PNG data URL }. */
export function readThumbs(storage) {
  const all = readJson(storage, THUMBS, {});
  return Object.fromEntries(Object.entries(all).filter(([, v]) => typeof v === 'string' && v.startsWith('data:image/png')));
}

/** Keeps the thumbnail of a model; too large ones are not kept. Returns an error text or ''. */
export function saveThumb(storage, name, dataUrl) {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/png') || dataUrl.length > MAX_THUMB) return 'The thumbnail is not kept (it is too large).';
  const all = readJson(storage, THUMBS, {});
  all[name] = dataUrl;
  return write(storage, THUMBS, JSON.stringify(all));
}

/** A name not in `names`: base, then "base 2", "base 3", ... */
export function freeName(names, base) {
  if (!names.includes(base)) return base;
  let n = 2;
  while (names.includes(`${base} ${n}`)) n += 1;
  return `${base} ${n}`;
}

/** Renames a kept model (with its thumbnail). Returns an error text or ''. */
export function renameModel(storage, from, to) {
  const name = to.trim();
  const all = readJson(storage, LIST, {});
  if (typeof all[from] !== 'string') return `${from} is not kept in this browser.`;
  if (name === '') return 'Type a name first.';
  if (name === from) return '';
  if (name in all) return `There is a model called ${name} already.`;
  all[name] = all[from];
  delete all[from];
  const thumbs = readJson(storage, THUMBS, {});
  if (from in thumbs) {
    thumbs[name] = thumbs[from];
    delete thumbs[from];
    write(storage, THUMBS, JSON.stringify(thumbs));
  }
  return write(storage, LIST, JSON.stringify(all));
}

/** Copies a kept model (and its thumbnail) as "<name> copy"; returns { name, error }. */
export function duplicateModel(storage, from) {
  const all = readJson(storage, LIST, {});
  if (typeof all[from] !== 'string') return { name: '', error: `${from} is not kept in this browser.` };
  const name = freeName(Object.keys(all), `${from} copy`);
  all[name] = all[from];
  const thumbs = readJson(storage, THUMBS, {});
  if (from in thumbs) {
    thumbs[name] = thumbs[from];
    write(storage, THUMBS, JSON.stringify(thumbs));
  }
  return { name, error: write(storage, LIST, JSON.stringify(all)) };
}

/** { name, text } of the Studstash parts export that was imported last, or null. */
export function readOwned(storage) {
  const v = readJson(storage, OWNED, null);
  return v && typeof v.text === 'string' ? { name: String(v.name ?? ''), text: v.text } : null;
}

export const writeOwned = (storage, name, text) => write(storage, OWNED, JSON.stringify({ name, text }));

export function clearOwned(storage) {
  try {
    storage.removeItem(OWNED);
  } catch {
    // nothing kept, nothing to forget
  }
}
