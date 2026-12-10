import { test } from 'node:test';
import assert from 'node:assert/strict';
import { versionOf } from '../../public/js/part-cache.js';

test('the library version is a stable hash without crypto.subtle (plain http, #95)', async () => {
  const a = await versionOf('etag\n0 LDConfig');
  assert.match(a, /^[0-9a-f]{28}$/);
  assert.equal(await versionOf('etag\n0 LDConfig'), a);
  assert.notEqual(await versionOf('etag\n0 LDConfig '), a);
  assert.match(await versionOf(''), /^[0-9a-f]{28}$/);
});

test('the picture cache keeps pictures per library version and a new version empties it (#154)', async () => {
  const { openPictureCache } = await import('../../public/js/part-cache.js');
  const { fakeIndexedDB } = await import('../helpers/fake-idb.js');
  const idb = fakeIndexedDB();
  const first = await openPictureCache('v1', idb);
  assert.equal(first.stored, true);
  assert.equal(first.has('n 3001.dat'), false);
  assert.equal(await first.get('n 3001.dat'), null);
  first.put('n 3001.dat', 'data:image/png;base64,AAAA');
  assert.equal(await first.get('n 3001.dat'), 'data:image/png;base64,AAAA');
  await first.flush();
  await first.flush(); // nothing waits: the writes so far
  // the next visit: the keys are known at once, the picture is read when asked for
  const again = await openPictureCache('v1', idb);
  assert.equal(again.has('n 3001.dat'), true);
  assert.equal(await again.get('n 3001.dat'), 'data:image/png;base64,AAAA');
  // offline: what is kept
  assert.equal((await openPictureCache(null, idb)).version, 'v1');
  // a library update
  const updated = await openPictureCache('v2', idb);
  assert.equal(updated.has('n 3001.dat'), false);
  assert.equal(await updated.get('n 3001.dat'), null);
});

test('without IndexedDB the pictures live in memory only (#154)', async () => {
  const { openPictureCache } = await import('../../public/js/part-cache.js');
  const { fakeIndexedDB } = await import('../helpers/fake-idb.js');
  for (const idb of [fakeIndexedDB({ failing: true }), null]) {
    const cache = await openPictureCache('v1', idb);
    assert.equal(cache.stored, false);
    cache.put('4 3001.dat', 'data:x');
    assert.equal(await cache.get('4 3001.dat'), 'data:x');
    await cache.flush();
  }
});

test('a picture the database cannot read is simply not there (#154)', async () => {
  const { openPictureCache } = await import('../../public/js/part-cache.js');
  const { fakeIndexedDB } = await import('../helpers/fake-idb.js');
  const idb = fakeIndexedDB();
  const cache = await openPictureCache('v1', idb);
  cache.put('n a.dat', 'data:a');
  await cache.flush();
  const again = await openPictureCache('v1', idb);
  idb.dbs.get('studbench-pictures').delete('pictures'); // the store is gone: reading throws
  assert.equal(await again.get('n a.dat'), null);
});

test('the parts cache works with the small IndexedDB too (#154 helper)', async () => {
  const { openPartCache } = await import('../../public/js/part-cache.js');
  const { fakeIndexedDB } = await import('../helpers/fake-idb.js');
  const idb = fakeIndexedDB();
  const cache = await openPartCache('v1', idb);
  cache.put('parts/3001.dat', '0 Brick');
  await cache.flush();
  assert.equal((await openPartCache('v1', idb)).get('parts/3001.dat'), '0 Brick');
});
