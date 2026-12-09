import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readHaptics, tick, writeHaptics } from '../../public/js/haptics.js';

test('the vibration is on by default, kept when switched off, and on when the storage is broken', () => {
  const data = new Map();
  const storage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) };
  assert.equal(readHaptics(storage), true);
  writeHaptics(storage, false);
  assert.equal(readHaptics(storage), false);
  writeHaptics(storage, true);
  assert.equal(readHaptics(storage), true);
  const broken = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } };
  assert.equal(readHaptics(broken), true);
  writeHaptics(broken, false); // no error
});

test('a tick buzzes only when on and where the browser can', () => {
  const calls = [];
  const nav = { vibrate: (ms) => { calls.push(ms); return true; } };
  assert.equal(tick(nav, true), true);
  assert.equal(tick(nav, false), false);
  assert.equal(tick(nav, true, 30), true);
  assert.deepEqual(calls, [12, 30]);
  assert.equal(tick({}, true), false); // Safari, desktops
  assert.equal(tick(undefined, true), false);
  assert.equal(tick({ vibrate: () => false }, true), false); // blocked (no user gesture yet)
  assert.equal(tick({ vibrate: () => { throw new Error('nope'); } }, true), false);
});
