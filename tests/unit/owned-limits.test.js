import { test } from 'node:test';
import assert from 'node:assert/strict';
import { colourDistance, leftColours, leftIn, limitToOwned, nearestColour, proposeSubstitutes } from '../../public/js/owned-limits.js';

const owned = new Map([['3001|4', 3], ['3001|1', 2], ['3001|2', 1], ['3023|71', 5], ['3020|999', 4]]);
const inventory = [
  { part: '3001.dat', colour: 4, count: 3 },
  { part: '3001.dat', colour: 1, count: 1 },
  { part: '3023.dat', colour: 71, count: 2 },
];

test('colour distance is zero for the same colour, symmetric, and infinite for unknown colours', () => {
  assert.equal(colourDistance(4, 4), 0);
  assert.equal(colourDistance(4, 1), colourDistance(1, 4));
  assert.equal(colourDistance(4, 999), Infinity);
  assert.ok(colourDistance(4, 25) < colourDistance(4, 1), 'red is nearer to orange than to blue');
  assert.ok(colourDistance(71, 72) < colourDistance(71, 0));
});

test('the nearest colour is never the colour itself; unknown colours give null; ties go to the lower code', () => {
  assert.equal(nearestColour(4, [4, 1, 25]), 25);
  assert.equal(nearestColour(4, [4]), null);
  assert.equal(nearestColour(4, []), null);
  assert.equal(nearestColour(4, [999]), null);
  assert.equal(nearestColour(999, [1]), null);
  assert.equal(nearestColour(15, [2, 2]), 2);
  assert.equal(nearestColour(71, [72, 70]), nearestColour(71, [70, 72]));
});

test('what is left is owned minus used, never below zero', () => {
  assert.equal(leftIn(owned, inventory, '3001.dat', 4), 0);
  assert.equal(leftIn(owned, inventory, '3001.dat', 1), 1);
  assert.equal(leftIn(owned, inventory, '3023.dat', 71), 3);
  assert.equal(leftIn(owned, inventory, '3005.dat', 4), 0);
  assert.equal(leftIn(owned, [{ part: '3005.dat', colour: 4, count: 2 }], '3001.dat', 4), 3);
  assert.equal(leftIn(owned, [{ part: '3001.dat', colour: 4, count: 9 }], '3001.dat', 4), 0);
});

test('the colours with parts left are listed, most first, and the palette is limited to them', () => {
  assert.deepEqual(leftColours(owned, inventory, '3001.dat'), [{ colour: 1, left: 1 }, { colour: 2, left: 1 }]);
  assert.deepEqual(leftColours(owned, inventory, '3005.dat'), []);
  const parts = [{ part: '3001.dat' }, { part: '3005.dat' }, { part: '3023.dat' }];
  assert.deepEqual(limitToOwned(parts, owned, inventory).map((p) => p.part), ['3001.dat', '3023.dat']);
  assert.deepEqual(limitToOwned(parts, owned, [{ part: '3023.dat', colour: 71, count: 5 }]).map((p) => p.part), ['3001.dat']);
});

test('substitutes use the nearest free colour of the same part and share what is free', () => {
  const used = [{ part: '3001.dat', colour: 4, count: 6 }, { part: '3023.dat', colour: 71, count: 1 }];
  const { changes, unresolved } = proposeSubstitutes(owned, used);
  // red: owned 3, uses 6, three missing; blue (2 free... one is used) and green (1) are the colours with parts free
  assert.equal(changes.reduce((n, c) => n + c.count, 0), 3);
  assert.ok(changes.every((c) => c.from === 4 && c.file === '3001.dat' && c.part === '3001'));
  assert.deepEqual(unresolved, []);
  const taken = new Map();
  for (const c of changes) taken.set(c.to, (taken.get(c.to) ?? 0) + c.count);
  assert.ok(taken.get(1) <= 2 && taken.get(2) <= 1, 'no colour is used beyond what is free');
});

test('parts with no free colour stay unresolved, and nothing is proposed when all is owned', () => {
  const none = proposeSubstitutes(owned, [{ part: '3005.dat', colour: 4, count: 2 }, { part: '3001.dat', colour: 4, count: 3 }]);
  assert.deepEqual(none.changes, []);
  assert.deepEqual(none.unresolved, [{ part: '3005', file: '3005.dat', colour: 4, count: 2 }]);
  assert.deepEqual(proposeSubstitutes(owned, inventory), { changes: [], unresolved: [] });
  // the part is owned only in a colour without a known RGB: no substitute
  assert.deepEqual(proposeSubstitutes(owned, [{ part: '3020.dat', colour: 4, count: 1 }]).unresolved.length, 1);
  // more missing than free: the rest is unresolved
  const some = proposeSubstitutes(new Map([['3001|1', 1]]), [{ part: '3001.dat', colour: 4, count: 3 }]);
  assert.deepEqual(some.changes, [{ part: '3001', file: '3001.dat', from: 4, to: 1, count: 1 }]);
  assert.equal(some.unresolved[0].count, 2);
});
