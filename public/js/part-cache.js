// The parts library cache in the browser (#41): every library file the editor read from the
// server (and every place where a file was not) is kept in IndexedDB, so opening the page again
// needs no requests for parts already used. The cache belongs to one version of the library
// (a hash of LDConfig.ldr and its ETag); a new library empties it.

const DB = 'studbench-parts';
const FILES = 'files';
const META = 'meta';
const FLUSH_MS = 300;

function request(req) {
  return new Promise((done, fail) => {
    const settle = () => (req.error ? fail(req.error) : done(req.result));
    req.onsuccess = settle;
    req.onerror = settle;
  });
}

function openDb(idb) {
  const req = idb.open(DB, 1);
  req.onupgradeneeded = () => {
    req.result.createObjectStore(FILES);
    req.result.createObjectStore(META);
  };
  return request(req);
}

/** A short hex hash of a text (SHA-256). */
export async function versionOf(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest).slice(0, 12)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Opens the cache for a library version: { has(path), get(path), put(path, text), flush(), size }.
 * Version null (offline, the version is unknown) takes the cache as it was kept.
 * get gives the text, or null for a file the library does not have. Without IndexedDB (or when it
 * fails) the cache only lives in memory.
 */
export async function openPartCache(version, idb = globalThis.indexedDB) {
  const entries = new Map();
  let db = null;
  try {
    db = await openDb(idb);
    const tx = db.transaction([FILES, META], 'readwrite');
    const stored = await request(tx.objectStore(META).get('version'));
    version ??= stored;
    if (stored !== version) {
      tx.objectStore(FILES).clear();
      tx.objectStore(META).put(version, 'version');
    } else {
      const [keys, values] = await Promise.all([request(tx.objectStore(FILES).getAllKeys()), request(tx.objectStore(FILES).getAll())]);
      keys.forEach((key, i) => entries.set(key, values[i]));
    }
  } catch {
    db = null; // private windows and old browsers: memory only
  }

  let pending = new Map();
  let timer = 0;
  async function flush() {
    clearTimeout(timer);
    if (!db || !pending.size) return;
    const batch = pending;
    pending = new Map();
    const tx = db.transaction(FILES, 'readwrite');
    for (const [path, text] of batch) tx.objectStore(FILES).put(text, path);
    await new Promise((done) => {
      tx.oncomplete = done;
      tx.onerror = done; // a full disk only costs the cache
      tx.onabort = done;
    });
  }

  return {
    version,
    has: (path) => entries.has(path),
    get: (path) => entries.get(path) ?? null,
    put(path, text) {
      entries.set(path, text);
      pending.set(path, text);
      clearTimeout(timer);
      timer = setTimeout(flush, FLUSH_MS);
    },
    flush,
    get size() { return entries.size; },
    get stored() { return !!db; },
  };
}

/** A library source that answers from the cache first and fills it. */
export function cachedSource(source, cache) {
  return {
    ...source,
    cache,
    async read(path) {
      if (cache.has(path)) return cache.get(path);
      const text = await source.read(path);
      cache.put(path, text);
      return text;
    },
  };
}
