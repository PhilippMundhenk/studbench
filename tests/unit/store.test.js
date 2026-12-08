import { test } from 'node:test';
import assert from 'node:assert/strict';
import { saveFile, loadFile, deleteFile } from '../../public/js/store.js';

// a minimal IndexedDB stand-in: one object store in a Map; `fail` makes a step fail
function fakeIdb({ fail } = {}) {
  const data = new Map();
  const later = (fn) => setTimeout(fn, 0);
  const db = {
    closed: 0,
    close() { db.closed += 1; },
    objectStoreNames: { contains: () => true },
    transaction() {
      const tx = {};
      const request = (op) => {
        const req = {};
        later(() => {
          if (fail === 'tx-error') { tx.error = new Error('quota'); return tx.onerror(); }
          if (fail === 'tx-abort') { tx.error = new Error('aborted'); return tx.onabort(); }
          req.result = op();
          tx.oncomplete();
        });
        return req;
      };
      tx.objectStore = () => ({
        put: (value, key) => request(() => { data.set(key, value); return key; }),
        get: (key) => request(() => data.get(key)),
        delete: (key) => request(() => { data.delete(key); }),
      });
      return tx;
    },
  };
  return {
    db,
    data,
    open() {
      const req = {};
      later(() => {
        if (fail === 'open') { req.error = new Error('blocked'); return req.onerror(); }
        req.result = Object.assign(db, { createObjectStore: (name) => { db.created = name; } });
        req.onupgradeneeded();
        req.onsuccess();
      });
      return req;
    },
  };
}

test('a file is saved, loaded and deleted', async () => {
  const idb = fakeIdb();
  await saveFile('k', 'blob', idb);
  assert.equal(idb.db.created, 'files');
  assert.equal(await loadFile('k', idb), 'blob');
  await deleteFile('k', idb);
  assert.equal(await loadFile('k', idb), null);
  assert.equal(idb.db.closed, 4);
});

test('errors from opening, writing and aborting are passed on', async () => {
  await assert.rejects(loadFile('k', fakeIdb({ fail: 'open' })), /blocked/);
  await assert.rejects(saveFile('k', 'x', fakeIdb({ fail: 'tx-error' })), /quota/);
  await assert.rejects(deleteFile('k', fakeIdb({ fail: 'tx-abort' })), /aborted/);
});
