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
