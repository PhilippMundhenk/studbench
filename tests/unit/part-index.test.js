import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIndex, categoriesOf, entryOf, headerOf, indexLine, parseIndex } from '../../public/js/part-index.js';
import { partName, registerParts, searchParts } from '../../public/js/palette.js';

test('the header of a part file: description, !CATEGORY and !LDRAW_ORG type', () => {
  const text = '\u{FEFF}0 Brick  2 x  4\r\n0 Name: 3001.dat\r\n0 !LDRAW_ORG Part UPDATE 2004-03\r\n0 !CATEGORY Brick\r\n0 !CATEGORY Other\r\n';
  assert.deepEqual(headerOf(text), { description: 'Brick  2 x  4', category: 'Brick', type: 'Part UPDATE 2004-03' });
  assert.deepEqual(headerOf(null), { description: '', category: '', type: '' });
  assert.equal(indexLine('3001.dat', '0 A\tB\n'), '3001.dat\tA B\t\t');
});

test('the palette leaves out aliases, physical colours, obsolete, moved and non-part files', () => {
  assert.deepEqual(entryOf('3001.dat\tBrick  2 x  4\t\tPart'), { part: '3001.dat', name: 'Brick 2 x 4', category: 'Brick' });
  assert.deepEqual(entryOf('PARTS\\32523.DAT\tTechnic Beam 3\tTechnic\tPart'), { part: '32523.dat', name: 'Technic Beam 3', category: 'Technic' });
  for (const line of ['a.dat\t=Brick alias\t\tPart', 'b.dat\t_Brick red\t\tPart', 'c.dat\t~Moved to 3001\t\tPart', 'd.dat\tMoved to 3002\t\tPart',
    'e.dat\tBrick\t\tPart Alias', 'f.dat\tBrick\t\tPhysical_Colour', 'g.dat\tStud\t\tPrimitive', 'h.dat\t\t\tPart', 'bad name.dat\tX\t\tPart', '']) {
    assert.equal(entryOf(line), null, line);
  }
});

test('an index is parsed unique, sorted by category and name (numbers in order); categories listed', () => {
  const text = ['3010.dat\tBrick  1 x  4\t\tPart', '3001.dat\tBrick  2 x  4\t\tPart', '3001.dat\tBrick again\t\tPart',
    '3004.dat\tBrick  1 x  2\t\tPart', '3020.dat\tPlate  2 x  4\t\tPart', '', '32523.dat\tTechnic Beam 3\tTechnic\tPart'].join('\r\n');
  const entries = parseIndex(text);
  assert.deepEqual(entries.map((e) => e.part), ['3004.dat', '3010.dat', '3001.dat', '3020.dat', '32523.dat']);
  assert.deepEqual(categoriesOf(entries), ['Brick', 'Plate', 'Technic']);
  assert.deepEqual(parseIndex(null), []);
});

test('a ZIP library is indexed part by part with progress', async () => {
  const files = { 'parts/3001.dat': '0 Brick  2 x  4\n', 'parts/3020.dat': '0 Plate  2 x  4\n', 'parts/bad.dat': null };
  const source = { list: () => Object.keys(files), read: async (f) => { if (files[f] === null) throw new Error('damaged'); return files[f]; } };
  const seen = [];
  const text = await buildIndex(source, (done, total) => seen.push([done, total]), 2);
  assert.deepEqual(text.split('\n'), ['3001.dat\tBrick  2 x  4\t\t', '3020.dat\tPlate  2 x  4\t\t', 'bad.dat\t\t\t']);
  assert.deepEqual(seen, [[2, 3], [3, 3]]);
  assert.equal(parseIndex(text).length, 2);
  assert.equal(await buildIndex({ list: () => ['parts/a.dat'], read: async () => '0 A' }), 'a.dat\tA\t\t'); // no progress callback
});

test('library names are used for every part, and 20,000 entries are searched quickly', () => {
  registerParts([{ part: '32523.dat', name: 'Technic Beam 3' }]);
  assert.equal(partName('32523.dat'), 'Technic Beam 3');
  assert.equal(partName('3001.dat'), 'Brick 2 x 4'); // the built-in names stay
  assert.equal(partName('99999.dat'), '99999');
  const many = Array.from({ length: 20000 }, (_, i) => ({ part: `p${i}.dat`, name: `Brick 1 x ${i % 16}`, category: 'Brick' }));
  searchParts('brick 1 x 4', { parts: many }); // fills the word cache
  const start = performance.now();
  const found = searchParts('brick 1 x 4', { parts: many });
  assert.equal(found.length, 1250);
  assert.ok(performance.now() - start < 200, 'a search of 20,000 parts takes well under 200 ms');
  registerParts([]);
});
