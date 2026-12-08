import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { compareUsage, missingCsv, ownedFromRows, totalText } from '../../public/js/used-owned.js';
import { createIdMap } from '../../public/js/id-map.js';
import { parseOwnedParts } from '../../public/js/owned-parts.js';

const map = createIdMap(JSON.parse(readFileSync(resolve(import.meta.dirname, '../../public/data/id-map.json'), 'utf8')));
const used = [
  { part: '3001.dat', colour: 4, count: 3 },
  { part: '3023.dat', colour: 71, count: 2 },
  { part: '3020.dat', colour: 1, count: 1 },
];

test('colours are found by name, ignoring case and gray/grey', () => {
  assert.equal(map.colorIdByName('red'), 4);
  assert.equal(map.colorIdByName('Light Bluish Grey'), 71);
  assert.equal(map.colorIdByName('no such colour'), null);
});

test('a Rebrickable export gives owned counts per LDraw part and colour', () => {
  const rows = parseOwnedParts('Part,Color,Quantity\n3001,4,1\n3001,4,1\n3023,71,5\n');
  const { owned, messages } = ownedFromRows(map, rows);
  assert.equal(owned.get('3001|4'), 2);
  assert.equal(owned.get('3023|71'), 5);
  assert.deepEqual(messages, []);
});

test('a BrickLink export is matched by colour name; what does not match is said in words', () => {
  const xml = '<INVENTORY><ITEM><ITEMTYPE>P</ITEMTYPE><ITEMID>3001</ITEMID><COLOR>5</COLOR><MINQTY>3</MINQTY></ITEM>'
    + '<ITEM><ITEMTYPE>P</ITEMTYPE><ITEMID>3023</ITEMID><COLOR>999</COLOR><MINQTY>1</MINQTY></ITEM></INVENTORY>';
  const { owned, messages } = ownedFromRows(map, parseOwnedParts(xml));
  assert.equal(owned.get('3001|4'), 3);
  assert.equal(messages.length, 1);
  assert.match(messages[0], /Part 3023: 1 piece in no known colour/);
  const odd = ownedFromRows(map, [{ part: '3001', color: 'Nonsense', quantity: 2, spare: false }, { part: '3001', color: '9999', quantity: 2, spare: false }]);
  assert.match(odd.messages[0], /the colour "Nonsense"/);
  assert.match(odd.messages[1], /Rebrickable colour "9999"/);
});

test('used, owned and missing per part and colour, and the total', () => {
  const { owned } = ownedFromRows(map, parseOwnedParts('Part,Color,Quantity\n3001,4,2\n3023,71,5\n'));
  const { rows, total } = compareUsage(owned, used);
  assert.deepEqual(rows.map((r) => [r.part, r.colour, r.used, r.owned, r.missing]), [
    ['3001', 4, 3, 2, 1],
    ['3020', 1, 1, 0, 1],
    ['3023', 71, 2, 5, 0],
  ]);
  assert.deepEqual(total, { used: 6, owned: 4, missing: 2 });
  assert.equal(totalText(total), 'Total: 6 pieces used, 4 owned, 2 missing.');
  assert.equal(totalText({ used: 1, owned: 1, missing: 0 }), 'You own every part: 1 piece used, none missing.');
  assert.equal(totalText({ used: 0, owned: 0, missing: 0 }), 'The model has no parts yet.');
});

test('the missing list is a Rebrickable CSV of what is missing', () => {
  const { rows } = compareUsage(new Map([['3001|4', 2]]), used.concat({ part: '3003.dat', colour: 16, count: 2 }));
  const r = missingCsv(map, rows, 'My house');
  assert.equal(r.csv, 'Part,Color,Quantity\n3001,4,1\n3020,1,1\n3023,71,2\n');
  assert.equal(r.fileName, 'My-house-missing.csv');
  assert.equal(r.messages.length, 1);
  assert.match(r.messages[0], /Part 3003/);
});
