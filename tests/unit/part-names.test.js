// Part and colour names in other languages (#98): the word tables, the localised names and the search words.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { coverage, colourWord, englishFor, fold, loadPartWords, localise, queryWords, usePartWords } from '../../public/js/part-names.js';
import { PARTS, colourName, localName, searchParts } from '../../public/js/palette.js';

const table = (lang) => JSON.parse(readFileSync(resolve(import.meta.dirname, `../../public/i18n/parts/${lang}.json`), 'utf8'));
const use = (lang) => usePartWords(lang === 'en' ? null : table(lang));
const name = (d) => localise(d).text;
const found = (query) => searchParts(query).map((p) => p.part);

afterEach(() => usePartWords(null));

test('English needs no table: names stay as they are', () => {
  assert.deepEqual(localise('Brick  2 x  4'), { text: 'Brick 2 x 4', complete: true, missing: [] });
  assert.equal(name(''), '');
  assert.equal(colourWord('Red'), 'Red');
  assert.deepEqual(queryWords('2x4 bricks'), [['2'], ['x'], ['4'], ['bricks', 'brick']]);
});

test('German: words, angles of slopes, phrases, adjectives after the noun', () => {
  use('de');
  assert.equal(name('Brick  2 x  4'), 'Stein 2 x 4');
  assert.equal(name('Plate Round 1 x 1 with Hole'), 'Platte rund 1 x 1 mit Loch');
  assert.equal(name('Slope 45 2 x 2'), 'Dachstein 45° 2 x 2');
  assert.equal(name('Slope 2 x 2'), 'Dachstein 2 x 2'); // no angle: no degree sign
  assert.equal(name('Minifig Steering Wheel'), 'Minifigur Lenkrad');
  assert.equal(name('Brick 1 x 2 with Studs on One Side'), 'Stein 1 x 2 mit Noppen auf einer Seite');
  assert.equal(name('Wheel 11mm D. x 6mm'), 'Rad 11mm D. x 6mm'); // units stay
  assert.equal(name('Brick 1 x 2 with Black Pattern'), 'Stein 1 x 2 mit Schwarz Muster'); // colours from the colour table
  assert.equal(colourWord('Light Bluish Grey'), 'Hell-Blaugrau');
  assert.equal(colourWord('Magenta'), 'Magenta'); // not in the table: English
});

test('a word the table does not know stays English and the name is incomplete', () => {
  use('de');
  assert.deepEqual(localise('Minifig Torso Hoodie'), { text: 'Minifigur Torso Hoodie', complete: false, missing: ['hoodie'] });
});

test('French and Spanish: adjectives agree with the noun', () => {
  use('fr');
  assert.equal(name('Plate Round 1 x 1 with Hole'), 'Plaque ronde 1 x 1 avec trou');
  assert.equal(name('Cone 1 x 1 Round'), 'Cône 1 x 1 rond');
  use('es');
  assert.equal(name('Brick Round 2 x 2'), 'Ladrillo redondo 2 x 2');
  assert.equal(name('Plate Round 2 x 2'), 'Placa redonda 2 x 2');
});

test('Hindi and Chinese: adjective before the noun, Hindi postpositions after, Chinese without spaces', () => {
  use('hi');
  assert.equal(name('Plate Round 1 x 1 with Hole'), 'गोल प्लेट 1 x 1 छेद के साथ');
  assert.equal(name('brick'), 'ईंट'); // no capitals in Devanagari
  use('zh');
  assert.equal(name('Plate Round 1 x 1 with Hole'), '圆形板 1 x 1 带孔');
  assert.equal(name('Technic Axle 4'), '机械组轴 4');
});

test('search words: plurals, umlauts, accents and compounds map to the English words', () => {
  use('de');
  assert.ok(englishFor('Steine').includes('brick'));
  assert.ok(englishFor('Platten').includes('plate'));
  assert.ok(englishFor('dach').includes('slope')); // the beginning of Dachstein
  assert.ok(englishFor('Räder').includes('wheel')); // umlauts are loose
  assert.equal(fold('Fliese°'), 'fliese');
  assert.ok(!englishFor('in').includes('one')); // short forms only by their beginning
  use('fr');
  assert.ok(englishFor('briques').includes('brick'));
  assert.ok(englishFor('fenetre').includes('window')); // without the accent
  use('zh');
  assert.deepEqual(queryWords('2x4砖块').map((w) => w[0]), ['2', 'x', '4', '砖块']);
  assert.ok(queryWords('砖块')[0].includes('brick'));
  assert.deepEqual(queryWords('龙'), [['龙']]); // not in the table: itself
});

test('the palette search finds parts by translated words, and English always works', () => {
  use('de');
  assert.deepEqual(found('Stein 2x4'), ['3001.dat']);
  assert.deepEqual(found('steine 2 x 4'), ['3001.dat']);
  assert.ok(found('Platte').includes('3020.dat'));
  assert.deepEqual(found('brick 2x4'), ['3001.dat']);
  assert.ok(found('Achse').includes('3704.dat'));
  assert.deepEqual(found('Drache'), []);
  use('zh');
  assert.deepEqual(found('砖块2x4'), ['3001.dat']);
  use('fr');
  assert.deepEqual(found('brique 2 x 4'), ['3001.dat']);
  use('es');
  assert.deepEqual(found('ladrillos 2x4'), ['3001.dat']);
  use('hi');
  assert.deepEqual(found('ईंट 2x4'), ['3001.dat']);
});

test('colour and part names of the palette follow the table', () => {
  use('de');
  assert.equal(colourName(4), 'Rot');
  assert.equal(colourName(999), 'Colour 999'); // the interface text, not the table
  assert.equal(localName('3001.dat'), 'Stein 2 x 4');
  usePartWords(null);
  assert.equal(colourName(4), 'Red');
  assert.equal(localName('3001.dat'), 'Brick 2 x 4');
});

test('every built-in part is fully translated in every language', () => {
  for (const lang of ['de', 'es', 'fr', 'hi', 'zh']) {
    use(lang);
    for (const p of PARTS) assert.ok(localise(p.name).complete, `${lang}: ${p.name}`);
    assert.equal(coverage(PARTS.map((p) => p.name)).share, 1);
  }
});

test('the coverage report counts complete names and the words missing most often', () => {
  use('de');
  const result = coverage(['Brick 2 x 4', 'Brick Hoodie', 'Hoodie Pocket']);
  assert.equal(result.share, 1 / 3);
  assert.deepEqual(result.missing, [['hoodie', 2], ['pocket', 1]]);
  assert.equal(coverage([]).share, 1);
});

test('loading a table: English needs none; a missing or broken table means English names', async () => {
  assert.equal(await loadPartWords('en'), false);
  assert.equal(await loadPartWords(''), false);
  let asked = '';
  assert.equal(await loadPartWords('de', async (url) => { asked = url; return table('de'); }), true);
  assert.match(asked, /\/i18n\/parts\/de\.json$/);
  assert.equal(name('Brick 1 x 1'), 'Stein 1 x 1');
  assert.equal(await loadPartWords('fr', async () => { throw new Error('offline'); }), false);
  assert.equal(name('Brick 1 x 1'), 'Brick 1 x 1');
  assert.equal(await loadPartWords('es', async () => null), false);
  usePartWords('not a table');
  assert.equal(name('Brick 1 x 1'), 'Brick 1 x 1');
  // a table with a word in the short form and with alternative forms
  usePartWords({ words: { brick: { t: 'Stein', alt: ['Baustein'] } } });
  assert.ok(englishFor('Baustein').includes('brick'));
  assert.equal(name('Brick'), 'Stein');
});
