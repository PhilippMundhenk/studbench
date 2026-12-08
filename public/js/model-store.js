// Models kept in the browser (localStorage), as LDraw text: the current model, so a reload loses
// nothing, the author's name, and a named list ("Models in this browser"). The container keeps no
// models: its only server code is the parts library download (ADR 0002), and a writable
// endpoint without a login would let anyone on the network fill the data folder. Files on disk
// are the exchange format (.ldr / .mpd).
const CURRENT = 'studbench.current';
const LIST = 'studbench.models';
const AUTHOR = 'studbench.author';
const OWNED = 'studbench.owned';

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
  return write(storage, LIST, JSON.stringify(all));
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
