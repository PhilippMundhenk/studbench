// Search finds the common part first (#216): the part the query names exactly, then the common parts (the
// kids' catalogue lists), then the rest; the closer and simpler parts first. The queries are the second touch
// review's (#202, finding M7), on a list shaped like the full library's index (sorted by category and name,
// so "Animal Ant" comes first), in all six languages through the part-word tables (#98).
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { usePartWords } from '../../public/js/part-names.js';
import { searchParts } from '../../public/js/palette.js';

const entry = (part, name, category = name.split(' ')[0]) => ({ part: `${part}.dat`, name, category });
// the shape of a library's index: alphabetical, with many parts whose names begin with the same words
const LIBRARY = [
  entry('23714', 'Animal Ant'),
  entry('6176', 'Animal Bunny'),
  ...Array.from({ length: 40 }, (_, i) => entry(`9${100 + i}`, `Animal Toy ${i}`)),
  entry('2429', 'Hinge Plate 1 x 4 Base', 'Hinge'),
  entry('3245a', 'Brick 1 x 2 x 2'),
  entry('2877', 'Brick 1 x 2 with Grille'),
  entry('3004', 'Brick 1 x 2'),
  entry('3001b', 'Brick 2 x 4 with Hole in Top'),
  entry('3001', 'Brick 2 x 4'),
  entry('3037', 'Slope Brick 45 2 x 4', 'Slope'),
  ...Array.from({ length: 30 }, (_, i) => entry(`8${200 + i}`, `Plate 2 x 4 with Pattern ${i}`)),
  entry('3020', 'Plate 2 x 4'),
  entry('4032a', 'Plate 2 x 2 Round with Axlehole'),
  entry('41879a', 'Minifig Hips and Legs Short without Hole', 'Minifig'),
  entry('73200b-f1', 'Minifig Hips and Legs (Standing)', 'Minifig'),
  entry('3823', 'Windscreen 2 x 4 x 2'),
  entry('4284', 'Windscreen 2 x 4 x 2 Inverted'),
  entry('30841', 'Windscreen 2 x 4 x 1.333'),
];
// the kids' catalogue lists, in their order (bricks first)
const LISTS = ['3005', '3004', '3001', '3020', '2429', '4032', '73200', '3823']; // numbers without the variant letter
const common = (p) => LISTS.indexOf(p.part.replace(/\.dat$/, '').replace(/(?<=\d)[a-z]$/i, '').replace(/-f1$/, ''));
const top = (query, n = 1, options = {}) => searchParts(query, { parts: LIBRARY, common, ...options }).slice(0, n).map((p) => p.part.replace('.dat', ''));
const table = (lang) => JSON.parse(readFileSync(resolve(import.meta.dirname, `../../public/i18n/parts/${lang}.json`), 'utf8'));

afterEach(() => usePartWords(null));

test('the part a query names comes first, typed the way the review typed it', () => {
  assert.deepEqual(top('plate 2 x 4'), ['3020']); // was not among the first 60
  assert.deepEqual(top('plate 2x4'), ['3020']);
  assert.deepEqual(top('2x4 plate'), ['3020']); // its words in any order
  assert.deepEqual(top('PLATE 2 X 4'), ['3020']);
  assert.deepEqual(top('3020'), ['3020']); // its number
  assert.deepEqual(top('brick 2 x 4'), ['3001']); // was at place 40
  assert.deepEqual(top('brick 1 x 2'), ['3004']); // was at place 15
  assert.deepEqual(top('windscreen 2 x 4 x 2', 2), ['3823', '4284']);
  // brackets are no part of a word: "(Standing)" is found by "standing"
  assert.deepEqual(top('hips and legs standing', 2), ['73200b-f1']);
});

test('then the common parts, then the rest; the closer and simpler part first in each', () => {
  // after the exact match: the common parts (the hinge plate is in the lists), then the many printed plates
  const plates = top('plate 2 x 4', 4);
  assert.deepEqual(plates.slice(0, 3), ['3020', '2429', '4032a']);
  assert.equal(plates[3], '8200'); // "Plate 2 x 4 …" holds the query as a phrase: before the others
  // the name holding the query as a phrase comes before one that has its words elsewhere
  assert.deepEqual(top('brick 2 x 4', 3), ['3001', '3001b', '3037']);
  // whole words before beginnings of words, then fewer words: Brick 1 x 2 x 2 before … with Grille
  assert.deepEqual(top('brick 1 x 2', 3), ['3004', '3245a', '2877']);
  // without the lists (the MCP server) the order is the same, but without the common tier
  assert.deepEqual(searchParts('plate 2 x 4', { parts: LIBRARY }).slice(0, 2).map((p) => p.part), ['3020.dat', '8200.dat']);
  // every match is still there, only in a better order
  assert.equal(searchParts('plate 2 x 4', { parts: LIBRARY, common }).length, searchParts('plate 2 x 4', { parts: LIBRARY }).length);
});

test('an empty search shows the parts used last, then the common parts in the lists\' order, not "Animal Ant"', () => {
  assert.deepEqual(top('', 4), ['3004', '3001', '3001b', '3020']); // a variant right after its plain part
  assert.deepEqual(top('', 3, { recent: ['3823.dat'] }), ['3823', '3004', '3001']);
  assert.equal(searchParts('', { parts: LIBRARY, common }).length, LIBRARY.length);
  assert.deepEqual(top('', 2, { common: () => -1 }), ['23714', '6176']); // no lists: the index's order
});

// a word of each language's table for "plate" and "brick", and the review's phrasing
const WORD = (lang, english) => {
  const entryOf = table(lang).words[english];
  return typeof entryOf === 'string' ? entryOf : entryOf.t;
};
for (const lang of ['en', 'de', 'es', 'fr', 'hi', 'zh']) {
  test(`in ${lang} the named part comes first as well`, () => {
    usePartWords(lang === 'en' ? null : table(lang));
    const plate = lang === 'en' ? 'plate' : WORD(lang, 'plate');
    const brick = lang === 'en' ? 'brick' : WORD(lang, 'brick');
    const join = (word, size) => (lang === 'zh' ? `${word}${size}` : `${word} ${size}`); // Chinese without spaces
    assert.deepEqual(top(join(plate, '2 x 4')), ['3020']);
    assert.deepEqual(top(join(brick, '2x4')), ['3001']);
    assert.deepEqual(top(join(brick, '1 x 2')), ['3004']);
  });
}
