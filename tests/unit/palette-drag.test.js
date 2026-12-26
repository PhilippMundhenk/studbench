import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sheetPickUp } from '../../public/js/palette-drag.js';
import { PICKUP_MS } from '../../public/js/touch.js';

test('a tile in the bottom sheet comes along when the finger leaves the sheet at its top (#242)', () => {
  const top = 600;
  // straight up within the sheet: the list follows the finger
  assert.equal(sheetPickUp({ dx: 0, dy: -40, held: 0, y: 700, top }), 'scroll');
  // over the sheet's top edge: the part comes along
  assert.equal(sheetPickUp({ dx: 0, dy: -140, held: 0, y: 590, top }), 'pick');
  // a hold or a sideways move picks it up at once, as beside a side palette (#211)
  assert.equal(sheetPickUp({ dx: 0, dy: -20, held: PICKUP_MS, y: 720, top }), 'pick');
  assert.equal(sheetPickUp({ dx: 30, dy: 4, held: 0, y: 736, top }), 'pick');
  // within the slop: wait, even above the edge (a tile half under the edge)
  assert.equal(sheetPickUp({ dx: 2, dy: -3, held: 0, y: 598, top }), 'wait');
  // down: the list follows
  assert.equal(sheetPickUp({ dx: 0, dy: 50, held: 0, y: 790, top }), 'scroll');
});
