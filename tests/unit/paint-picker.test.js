import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FIRST, colourOrder, stepIndex } from '../../public/js/paint-picker.js';

const COLOURS = [{ code: 4 }, { code: 1 }, { code: 14 }, { code: 2 }];

test('the colours used most in the model come first, then the palette order (#152)', () => {
  assert.deepEqual(colourOrder(COLOURS).map((c) => c.code), [4, 1, 14, 2]);
  assert.deepEqual(colourOrder(COLOURS, new Map([[2, 3], [14, 1]])).map((c) => c.code), [2, 14, 4, 1]);
  assert.deepEqual(colourOrder(COLOURS, new Map([[1, 2], [14, 2]])).map((c) => c.code), [1, 14, 4, 2]); // a tie keeps the order
  assert.ok(FIRST >= 6);
});

test('the arrow keys move between the swatches by one, or by a row, and stay inside (#178)', () => {
  assert.equal(stepIndex(2, 'ArrowRight', 7, 4), 3);
  assert.equal(stepIndex(2, 'ArrowLeft', 7, 4), 1);
  assert.equal(stepIndex(2, 'ArrowDown', 7, 4), 6);
  assert.equal(stepIndex(5, 'ArrowUp', 7, 4), 1);
  assert.equal(stepIndex(0, 'ArrowLeft', 7, 4), 0);
  assert.equal(stepIndex(6, 'ArrowRight', 7, 4), 6);
  assert.equal(stepIndex(5, 'ArrowDown', 7, 4), 6);
  assert.equal(stepIndex(-1, 'ArrowDown', 7, 4), 0); // from outside: the first
  assert.equal(stepIndex(2, 'a', 7, 4), -1);
  assert.equal(stepIndex(0, 'ArrowRight', 0, 4), -1);
});
