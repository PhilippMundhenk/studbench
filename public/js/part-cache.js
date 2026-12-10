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

/** A 53-bit hash of a text (cyrb53, public domain) as 14 hex digits. */
function cyrb53(text, seed) {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
}

/**
 * A short hex hash of a text, as the cache key of a library version. Not cryptographic on purpose:
 * `crypto.subtle` exists only in secure contexts (HTTPS or localhost), and Studbench is also opened
 * over plain http on the home network (#95).
 */
export async function versionOf(text) {
  const s = String(text);
  return cyrb53(s, 1) + cyrb53(s, 2);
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
  let writing = Promise.resolve(); // the writes under way, one after the other
  /** Writes what waits now; resolves when every write so far is done (#140: the tests wait for it). */
  function flush() {
    clearTimeout(timer);
    if (!db || !pending.size) return writing;
    const batch = pending;
    pending = new Map();
    writing = writing.then(() => new Promise((done) => {
      const tx = db.transaction(FILES, 'readwrite');
      for (const [path, text] of batch) tx.objectStore(FILES).put(text, path);
      tx.oncomplete = done;
      tx.onerror = done; // a full disk only costs the cache
      tx.onabort = done;
    }));
    return writing;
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

// The pictures of the parts (#154): every picture drawn for the palette is kept in its own IndexedDB
// database, per library version, so a group is drawn once per library update and not on every visit.
// IndexedDB works over plain http too (no Cache Storage, no service worker). The pictures are PNG data
// URLs: the palette, the instructions and the PDF (jsPDF) all take them as they are.
const PICTURES_DB = 'studbench-pictures';
const PICTURES = 'pictures';

function openPicturesDb(idb) {
  const req = idb.open(PICTURES_DB, 1);
  req.onupgradeneeded = () => {
    req.result.createObjectStore(PICTURES);
    req.result.createObjectStore(META);
  };
  return request(req);
}

/**
 * Opens the picture cache for a library version: { has(key), get(key), put(key, url), flush(), version, stored }.
 * Only the keys are read at the start; a picture is read when it is asked for. A different version empties it;
 * version null (offline) takes what is kept. Without IndexedDB the pictures live in memory only.
 */
export async function openPictureCache(version, idb = globalThis.indexedDB) {
  const keys = new Set();
  const memory = new Map(); // written this visit and not yet asked from the database
  let db = null;
  try {
    db = await openPicturesDb(idb);
    const tx = db.transaction([PICTURES, META], 'readwrite');
    const stored = await request(tx.objectStore(META).get('version'));
    version ??= stored;
    if (stored !== version) {
      tx.objectStore(PICTURES).clear();
      tx.objectStore(META).put(version, 'version');
    } else {
      for (const key of await request(tx.objectStore(PICTURES).getAllKeys())) keys.add(key);
    }
  } catch {
    db = null;
  }

  let pending = new Map();
  let timer = 0;
  let writing = Promise.resolve();
  function flush() {
    clearTimeout(timer);
    if (!db || !pending.size) return writing;
    const batch = pending;
    pending = new Map();
    writing = writing.then(() => new Promise((done) => {
      const tx = db.transaction(PICTURES, 'readwrite');
      for (const [key, url] of batch) tx.objectStore(PICTURES).put(url, key);
      tx.oncomplete = done;
      tx.onerror = done; // a full disk only costs the cache
      tx.onabort = done;
    }));
    return writing;
  }

  return {
    version,
    has: (key) => keys.has(key),
    /** The picture, or null when there is none (or the database failed). */
    async get(key) {
      if (memory.has(key)) return memory.get(key);
      if (!db || !keys.has(key)) return null;
      try {
        return (await request(db.transaction(PICTURES).objectStore(PICTURES).get(key))) ?? null;
      } catch {
        return null;
      }
    },
    put(key, url) {
      keys.add(key);
      memory.set(key, url);
      pending.set(key, url);
      clearTimeout(timer);
      timer = setTimeout(flush, FLUSH_MS);
    },
    flush,
    get stored() { return !!db; },
  };
}
