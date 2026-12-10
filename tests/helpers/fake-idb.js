// A small in-memory IndexedDB for the unit tests (#154): open with an upgrade, object stores with get,
// getAll, getAllKeys, put and clear, transactions that complete after their requests. Enough for
// part-cache.js; `failing` makes every open() fail, as in a private window of an old browser.
const later = (fn) => setTimeout(fn, 0);

/** A request that runs `work` later, then calls onsuccess and `after`. */
function req(work, after = () => {}) {
  const r = { result: undefined, error: null, onsuccess: null, onerror: null };
  later(() => {
    r.result = work();
    r.onsuccess?.();
    after();
  });
  return r;
}

export function fakeIndexedDB({ failing = false } = {}) {
  const dbs = new Map(); // name -> Map(store -> Map)
  return {
    dbs,
    open(name) {
      if (failing) throw new Error('IndexedDB is off');
      const r = { result: null, error: null, onsuccess: null, onerror: null, onupgradeneeded: null };
      later(() => {
        const fresh = !dbs.has(name);
        if (fresh) dbs.set(name, new Map());
        const stores = dbs.get(name);
        r.result = {
          createObjectStore: (store) => stores.set(store, new Map()),
          transaction() {
            const tx = { oncomplete: null, onerror: null, onabort: null };
            let open = 0;
            const settle = () => { open -= 1; if (open === 0) later(() => tx.oncomplete?.()); };
            const run = (work) => { open += 1; return req(work, settle); };
            tx.objectStore = (store) => {
              const map = stores.get(store);
              if (!map) throw new Error(`NotFoundError: no object store ${store}`);
              return {
                get: (key) => run(() => map.get(key)),
                getAll: () => run(() => [...map.values()]),
                getAllKeys: () => run(() => [...map.keys()]),
                put: (value, key) => run(() => { map.set(key, value); return key; }),
                clear: () => run(() => { map.clear(); }),
              };
            };
            return tx;
          },
        };
        if (fresh) r.onupgradeneeded?.();
        r.onsuccess?.();
      });
      return r;
    },
  };
}
