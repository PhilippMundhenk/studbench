import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PARTS, COLOURS, CATEGORIES, partName, colourName, searchParts } from '../../public/js/palette.js';

test('the palette offers bricks, plates, Technic parts and hinges with names and named colours', () => {
  assert.ok(PARTS.every((p) => /^\d+b?\.dat$/.test(p.part) && /^(Technic |Hinge )?((Brick|Plate) )?(\d x \d|Pin|Axle \d)/.test(p.name)));
  assert.equal(partName('3673.dat'), 'Technic Pin');
  assert.equal(new Set(COLOURS.map((c) => c.code)).size, COLOURS.length);
});

test('names for known and unknown parts and colours', () => {
  assert.equal(partName('3001.dat'), 'Brick 2 x 4');
  assert.equal(partName('99999.dat'), '99999');
  assert.equal(colourName(4), 'Red');
  assert.equal(colourName(999), 'Colour 999');
});

const files = (list) => list.map((p) => p.part);

test('every part has a known category', () => {
  assert.ok(PARTS.every((p) => CATEGORIES.includes(p.category)));
});

test('search needs all words, in any order, in name, number or category', () => {
  assert.equal(searchParts('').length, PARTS.length);
  assert.deepEqual(files(searchParts('brick 2 x 4')), ['3001.dat']);
  assert.deepEqual(files(searchParts('4 x 2 BRICK')), ['3001.dat']);
  assert.deepEqual(files(searchParts('2x4 brick')), ['3001.dat']);
  assert.deepEqual(files(searchParts('3001')), ['3001.dat']);
  assert.ok(searchParts('plate').every((p) => p.category === 'Plates'));
  assert.deepEqual(searchParts('brick plate'), []);
  assert.deepEqual(searchParts('zzz'), []);
});

test('the category narrows the search', () => {
  assert.ok(searchParts('1 x 2', { category: 'Plates' }).every((p) => p.category === 'Plates'));
  assert.equal(searchParts('', { category: 'Bricks' }).length, PARTS.filter((p) => p.category === 'Bricks').length);
  assert.deepEqual(searchParts('brick', { category: 'Plates' }), []);
});

test('recent parts come first when nothing is searched', () => {
  const list = searchParts('', { recent: ['3023.dat', '3001.dat'] });
  assert.deepEqual(files(list).slice(0, 2), ['3023.dat', '3001.dat']);
  assert.equal(list.length, PARTS.length);
  assert.equal(files(searchParts('brick', { recent: ['3023.dat'] }))[0], '3005.dat'); // searching keeps the order
});
