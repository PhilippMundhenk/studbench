import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PARTS, COLOURS, partName, colourName } from '../../public/js/palette.js';

test('the palette offers bricks and plates with names and named colours', () => {
  assert.ok(PARTS.every((p) => /^\d+\.dat$/.test(p.part) && /^(Brick|Plate) \d x \d$/.test(p.name)));
  assert.equal(new Set(COLOURS.map((c) => c.code)).size, COLOURS.length);
});

test('names for known and unknown parts and colours', () => {
  assert.equal(partName('3001.dat'), 'Brick 2 x 4');
  assert.equal(partName('99999.dat'), '99999');
  assert.equal(colourName(4), 'Red');
  assert.equal(colourName(999), 'Colour 999');
});
