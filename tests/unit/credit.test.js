import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LICENCE_TEXTS, licenceLinks } from '../../public/js/credit.js';

test('the licence lines of LDraw models link to their licence texts (#146)', () => {
  assert.deepEqual(licenceLinks('Licensed under CC BY 4.0 : see CAreadme.txt'), [LICENCE_TEXTS.by4]);
  assert.deepEqual(licenceLinks('Marked with CC0 1.0 : see CAreadme.txt'), [LICENCE_TEXTS.cc0]);
  assert.deepEqual(licenceLinks('Licensed under CC BY 2.0 and CC BY 4.0 : see CAreadme.txt'), [LICENCE_TEXTS.by2, LICENCE_TEXTS.by4]);
  assert.deepEqual(licenceLinks('Redistributable under CCAL version 2.0 : see CAreadme.txt'), [LICENCE_TEXTS.ccal]);
  assert.equal(LICENCE_TEXTS.ccal.url, LICENCE_TEXTS.by2.url); // CCAL 2.0 is CC BY 2.0
  assert.deepEqual(licenceLinks('cc-by-4.0'), [LICENCE_TEXTS.by4]);
});

test('an unknown or missing licence gets no link', () => {
  assert.deepEqual(licenceLinks('All rights reserved'), []);
  assert.deepEqual(licenceLinks(''), []);
  assert.deepEqual(licenceLinks(undefined), []);
});
