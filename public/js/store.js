// Keeps an opened complete.zip in the browser (IndexedDB), so it survives a reload. The archive
// is stored as one Blob; parts are unpacked from it when they are needed.

const DB = 'studbench';
const STORE = 'files';
export const LIBRARY_KEY = 'ldraw-complete.zip';

function open(idb) {
  return new Promise((done, fail) => {
    const req = idb.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => done(req.result);
    req.onerror = () => fail(req.error);
  });
}

async function run(idb, mode, action) {
  const db = await open(idb);
  try {
    return await new Promise((done, fail) => {
      const tx = db.transaction(STORE, mode);
      const req = action(tx.objectStore(STORE));
      tx.oncomplete = () => done(req.result);
      tx.onerror = () => fail(tx.error);
      tx.onabort = () => fail(tx.error);
    });
  } finally {
    db.close();
  }
}

export function saveFile(key, blob, idb = indexedDB) {
  return run(idb, 'readwrite', (store) => store.put(blob, key));
}

/** The stored Blob, or null. */
export async function loadFile(key, idb = indexedDB) {
  return (await run(idb, 'readonly', (store) => store.get(key))) ?? null;
}

export function deleteFile(key, idb = indexedDB) {
  return run(idb, 'readwrite', (store) => store.delete(key));
}
