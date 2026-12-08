import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LANGUAGES, LANGUAGE_KEY, formatNumber, language, pickLanguage, readLanguage, setLanguage, t, writeLanguage } from '../../public/js/i18n.js';

const memory = (data = {}) => ({ data, getItem: (k) => (k in data ? data[k] : null), setItem: (k, v) => { data[k] = v; } });

test('texts come from the English files, with placeholders filled in', () => {
  assert.equal(t('main.undo_nothing'), 'Nothing to undo.');
  assert.equal(t('main.undo_done', { what: 'placing Brick 2 x 4' }), 'Undid placing Brick 2 x 4.');
  assert.equal(t('main.undo_done'), 'Undid {what}.'); // a missing value stays visible
  assert.equal(t('no.such.key'), 'no.such.key');
});

test('the language: the stored choice, else the first browser language there is, else English', () => {
  assert.equal(pickLanguage('fr', ['de-DE']), 'fr');
  assert.equal(pickLanguage('', ['nl-NL', 'de-AT', 'en']), 'de');
  assert.equal(pickLanguage('xx', ['zh-CN']), 'zh');
  assert.equal(pickLanguage(undefined, ['nl']), 'en');
  assert.equal(pickLanguage(''), 'en');
  assert.deepEqual(Object.keys(LANGUAGES), ['en', 'de', 'es', 'fr', 'hi', 'zh']);
});

test('each profile keeps its own language; damaged or refused storage is no error', () => {
  const storage = memory();
  writeLanguage(storage, 'main', 'de');
  writeLanguage(storage, 'p1', 'fr');
  assert.equal(readLanguage(storage, 'main'), 'de');
  assert.equal(readLanguage(storage, 'p1'), 'fr');
  assert.equal(readLanguage(storage, 'p2'), '');
  writeLanguage(storage, 'p1', '');
  assert.equal(readLanguage(storage, 'p1'), '');
  storage.data[LANGUAGE_KEY] = '{bad';
  assert.equal(readLanguage(storage, 'main'), '');
  writeLanguage(storage, 'main', 'es');
  assert.equal(readLanguage(storage, 'main'), 'es');
  storage.data[LANGUAGE_KEY] = JSON.stringify({ main: 'xx' });
  assert.equal(readLanguage(storage, 'main'), '');
  assert.doesNotThrow(() => writeLanguage({ getItem: () => null, setItem: () => { throw new Error('full'); } }, 'main', 'de'));
});

test('another language is loaded per area; a missing text or file falls back to English', async () => {
  const urls = [];
  const load = async (url) => {
    urls.push(url);
    if (url.endsWith('/de/build.json')) return { 'main.undo_nothing': 'Nichts rückgängig zu machen.', 'main.undo_done': '{what} rückgängig gemacht.' };
    if (url.endsWith('/de/tools.json')) throw new Error('offline');
    return {};
  };
  assert.equal(await setLanguage('de', load), 'de');
  assert.equal(language(), 'de');
  assert.equal(urls.length, 5);
  assert.ok(urls.every((u) => u.includes('/i18n/de/')));
  assert.equal(t('main.undo_nothing'), 'Nichts rückgängig zu machen.');
  assert.equal(t('main.undo_done', { what: 'X' }), 'X rückgängig gemacht.');
  assert.equal(t('main.redo_nothing'), 'Nothing to redo.');
  assert.equal(formatNumber(1234.5), '1.234,5');
  assert.equal(await setLanguage('xx', load), 'en');
  assert.equal(t('main.undo_nothing'), 'Nothing to undo.');
  assert.equal(urls.length, 5); // English needs no loading
  assert.equal(formatNumber(1234.5), '1,234.5');
});
