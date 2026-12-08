import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_SHADOW_PARTS, qualityFor, readNicer, writeNicer } from '../../public/js/lighting.js';

test('the nicer rendering is on by default, off with the setting, and shadows go for very large models', () => {
  assert.deepEqual(qualityFor(), { shadows: true, environment: true, mapSize: 2048 });
  assert.deepEqual(qualityFor({ enabled: false, parts: 5 }), { shadows: false, environment: false, mapSize: 0 });
  assert.deepEqual(qualityFor({ parts: MAX_SHADOW_PARTS }), { shadows: true, environment: true, mapSize: 2048 });
  assert.deepEqual(qualityFor({ parts: MAX_SHADOW_PARTS + 1 }), { shadows: false, environment: true, mapSize: 2048 });
  assert.equal(qualityFor({ phone: true }).mapSize, 1024);
});

test('the choice is kept; a broken storage means on', () => {
  const data = new Map();
  const storage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) };
  assert.equal(readNicer(storage), true);
  writeNicer(storage, false);
  assert.equal(readNicer(storage), false);
  writeNicer(storage, true);
  assert.equal(readNicer(storage), true);
  const broken = { getItem: () => { throw new Error('off'); }, setItem: () => { throw new Error('off'); } };
  assert.equal(readNicer(broken), true);
  writeNicer(broken, false);
});
