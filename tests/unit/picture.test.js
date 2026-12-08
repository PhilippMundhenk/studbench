import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sizeText } from '../../public/js/picture.js';

test('the size text names the pixels of the picture', () => {
  assert.equal(sizeText(1280, 600, 1), 'The picture will be about 1280 × 600 pixels.');
  assert.equal(sizeText(1280.4, 600, 2), 'The picture will be about 2561 × 1200 pixels.');
});
