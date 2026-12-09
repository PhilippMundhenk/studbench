import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_LAYOUT, LAYOUT_KEY, isCompact, isFullscreenKey, readLayout, showFooter, writeLayout } from '../../public/js/layout.js';

const memory = (data = {}) => ({
  data,
  getItem: (k) => (k in data ? data[k] : null),
  setItem: (k, v) => { data[k] = v; },
});

test('everything is shown until a profile hides something; damaged data is ignored', () => {
  assert.deepEqual(readLayout(memory(), 'main'), DEFAULT_LAYOUT);
  assert.deepEqual(readLayout(memory({ [LAYOUT_KEY]: '{oops' }), 'main'), DEFAULT_LAYOUT);
  assert.deepEqual(readLayout(memory({ [LAYOUT_KEY]: JSON.stringify({ main: { toolbar: 'no', palette: false } }) }), 'main'), { toolbar: true, palette: false, footer: null });
});

test('each profile keeps its own layout', () => {
  const storage = memory();
  writeLayout(storage, 'main', { toolbar: false, palette: true, footer: true });
  writeLayout(storage, 'p1', { toolbar: true, palette: false, footer: false });
  assert.deepEqual(readLayout(storage, 'main'), { toolbar: false, palette: true, footer: true });
  assert.deepEqual(readLayout(storage, 'p1'), { toolbar: true, palette: false, footer: false });
  storage.data[LAYOUT_KEY] = 'null';
  writeLayout(storage, 'p2', DEFAULT_LAYOUT);
  assert.deepEqual(Object.keys(JSON.parse(storage.data[LAYOUT_KEY])), ['p2']);
  storage.data[LAYOUT_KEY] = '{bad';
  writeLayout(storage, 'p3', DEFAULT_LAYOUT);
  assert.deepEqual(Object.keys(JSON.parse(storage.data[LAYOUT_KEY])), ['p3']);
});

test('a browser that refuses to store is no error', () => {
  const refusing = { getItem: () => null, setItem: () => { throw new Error('full'); } };
  assert.doesNotThrow(() => writeLayout(refusing, 'main', DEFAULT_LAYOUT));
  assert.deepEqual(readLayout({ getItem: () => { throw new Error('off'); } }, 'main'), DEFAULT_LAYOUT);
});

test('F switches full screen, but not with Ctrl, Alt or Meta, nor typed into a field', () => {
  const key = (k, extra = {}) => ({ key: k, ctrlKey: false, altKey: false, metaKey: false, target: { tagName: 'CANVAS' }, ...extra });
  assert.equal(isFullscreenKey(key('f')), true);
  assert.equal(isFullscreenKey(key('F')), true);
  assert.equal(isFullscreenKey(key('g')), false);
  assert.equal(isFullscreenKey(key('f', { ctrlKey: true })), false);
  assert.equal(isFullscreenKey(key('f', { altKey: true })), false);
  assert.equal(isFullscreenKey(key('f', { metaKey: true })), false);
  assert.equal(isFullscreenKey(key('f', { target: { tagName: 'INPUT' } })), false);
});

test('the footer follows the profile\'s choice, else it is the ⓘ button in kids mode and on touch or short screens (#131)', () => {
  assert.equal(showFooter(null, { kids: false, small: false }), true);
  assert.equal(showFooter(null, { kids: true, small: false }), false);
  assert.equal(showFooter(null, { kids: false, small: true }), false);
  assert.equal(showFooter(true, { kids: true, small: true }), true);
  assert.equal(showFooter(false, { kids: false, small: false }), false);
});

test('the compact page: tablets, foldables and short screens, kids mode on all but phones, never in full screen (#131)', () => {
  assert.equal(isCompact({ full: false, compact: true, wide: true, kids: false }), true);
  assert.equal(isCompact({ full: false, compact: false, wide: true, kids: false }), false);
  assert.equal(isCompact({ full: false, compact: false, wide: true, kids: true }), true);
  assert.equal(isCompact({ full: false, compact: false, wide: false, kids: true }), false);
  assert.equal(isCompact({ full: true, compact: true, wide: true, kids: true }), false);
});
