import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FIRST, colourOrder } from '../../public/js/paint-picker.js';

const COLOURS = [{ code: 4 }, { code: 1 }, { code: 14 }, { code: 2 }];

test('the colours used most in the model come first, then the palette order (#152)', () => {
  assert.deepEqual(colourOrder(COLOURS).map((c) => c.code), [4, 1, 14, 2]);
  assert.deepEqual(colourOrder(COLOURS, new Map([[2, 3], [14, 1]])).map((c) => c.code), [2, 14, 4, 1]);
  assert.deepEqual(colourOrder(COLOURS, new Map([[1, 2], [14, 2]])).map((c) => c.code), [1, 14, 4, 2]); // a tie keeps the order
  assert.ok(FIRST >= 6);
});
