import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STATES, SHEET_QUERY, nextState, snapState } from '../../public/js/sheet.js';

test('a tap on the handle goes peek, half, full and back to peek (#137)', () => {
  assert.deepEqual(STATES, ['peek', 'half', 'full']);
  assert.equal(nextState('peek'), 'half');
  assert.equal(nextState('half'), 'full');
  assert.equal(nextState('full'), 'peek');
  assert.equal(nextState('unknown'), 'peek');
  assert.equal(SHEET_QUERY, '(max-width: 700px)'); // the same width as the phone rules in app.css
});

test('a dragged sheet snaps to the nearest height (#137)', () => {
  const heights = { peek: 200, half: 360, full: 500 };
  assert.equal(snapState(150, heights), 'peek');
  assert.equal(snapState(279, heights), 'peek');
  assert.equal(snapState(281, heights), 'half');
  assert.equal(snapState(440, heights), 'full');
  assert.equal(snapState(900, heights), 'full');
  // full no higher than half (a short phone): half, the first of the two
  assert.equal(snapState(400, { peek: 200, half: 360, full: 360 }), 'half');
});
