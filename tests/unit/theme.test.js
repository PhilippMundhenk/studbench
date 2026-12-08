import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeTheme, effectiveTheme, readTheme, storeTheme, STORAGE_KEY } from '../../public/js/theme.js';

function memoryStorage(initial = {}) {
  const data = { ...initial };
  return { data, getItem: (k) => (k in data ? data[k] : null), setItem: (k, v) => { data[k] = String(v); } };
}

const broken = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };

test('normalizeTheme accepts the three themes only', () => {
  assert.equal(normalizeTheme('dark'), 'dark');
  assert.equal(normalizeTheme('light'), 'light');
  assert.equal(normalizeTheme('system'), 'system');
  assert.equal(normalizeTheme('purple'), 'system');
  assert.equal(normalizeTheme(null), 'system');
});

test('effectiveTheme resolves System from the browser preference', () => {
  assert.equal(effectiveTheme('system', true), 'dark');
  assert.equal(effectiveTheme('system', false), 'light');
  assert.equal(effectiveTheme('light', true), 'light');
  assert.equal(effectiveTheme('dark', false), 'dark');
});

test('readTheme and storeTheme use the browser storage and survive a broken one', () => {
  const storage = memoryStorage();
  assert.equal(readTheme(storage), 'system');
  storeTheme(storage, 'dark');
  assert.equal(storage.data[STORAGE_KEY], 'dark');
  assert.equal(readTheme(storage), 'dark');
  storeTheme(storage, 'nonsense');
  assert.equal(storage.data[STORAGE_KEY], 'system');
  assert.equal(readTheme(broken), 'system');
  assert.doesNotThrow(() => storeTheme(broken, 'dark'));
});
