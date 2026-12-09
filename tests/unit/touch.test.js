import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LONG_PRESS_MS, PICK_RADIUS, TAP_SLOP, centreBar, nearestWithin, placeBar, pressKind, rectDistance, tapAction, travelled } from '../../public/js/touch.js';

test('a finger is still a tap within the slop, a drag beyond it', () => {
  assert.equal(TAP_SLOP, 10);
  assert.ok(LONG_PRESS_MS >= 400);
  assert.equal(travelled({ x: 0, y: 0 }, { x: 6, y: 8 }), false); // exactly 10 px
  assert.equal(travelled({ x: 0, y: 0 }, { x: 8, y: 8 }), true);
  assert.equal(travelled({ x: 0, y: 0 }, { x: 8, y: 8 }, 20), false);
});

test('the hit tolerance finds the nearest part within 24 px of the finger', () => {
  const r = { left: 100, top: 100, right: 120, bottom: 110 };
  assert.equal(rectDistance({ x: 110, y: 105 }, r), 0);
  assert.equal(rectDistance({ x: 90, y: 105 }, r), 10);
  assert.equal(rectDistance({ x: 123, y: 114 }, r), 5);
  const parts = [{ id: 1, rect: r }, { id: 2, rect: { left: 140, top: 100, right: 160, bottom: 110 } }];
  assert.equal(PICK_RADIUS, 24);
  assert.equal(nearestWithin({ x: 128, y: 105 }, parts), 1);
  assert.equal(nearestWithin({ x: 133, y: 105 }, parts), 2);
  assert.equal(nearestWithin({ x: 110, y: 140 }, parts), null);
  assert.equal(nearestWithin({ x: 110, y: 140 }, parts, 40), 1);
  assert.equal(nearestWithin({ x: 0, y: 0 }, []), null);
});

test('only a selected part moves under a finger; elsewhere the camera turns or, selecting more, a box', () => {
  assert.equal(pressKind({ hit: true, selected: true, more: false }), 'part');
  assert.equal(pressKind({ hit: true, selected: false, more: false }), 'camera');
  assert.equal(pressKind({ hit: true, selected: false, more: true }), 'camera');
  assert.equal(pressKind({ hit: false, selected: false, more: false }), 'camera');
  assert.equal(pressKind({ hit: false, selected: false, more: true }), 'box');
});

test('a tap selects, toggles with Select more, keeps a selected part and clears on empty space', () => {
  assert.equal(tapAction({ hit: true, selected: false, more: false, any: false }), 'select');
  assert.equal(tapAction({ hit: true, selected: true, more: false, any: true }), 'keep');
  assert.equal(tapAction({ hit: true, selected: true, more: true, any: true }), 'toggle');
  assert.equal(tapAction({ hit: true, selected: false, more: true, any: true }), 'toggle');
  assert.equal(tapAction({ hit: false, selected: false, more: false, any: true }), 'clear');
  assert.equal(tapAction({ hit: false, selected: false, more: false, any: false }), 'none');
  assert.equal(tapAction({ hit: false, selected: false, more: true, any: true }), 'none');
});

test('the context bar goes above the selection, else below, else to the nearest free place', () => {
  const area = { width: 400, height: 400 };
  const size = { width: 200, height: 60 };
  assert.deepEqual(placeBar({ left: 180, top: 200, right: 220, bottom: 240 }, size, area), { left: 100, top: 128 });
  // too close to the top: below it
  assert.deepEqual(placeBar({ left: 180, top: 20, right: 220, bottom: 60 }, size, area), { left: 100, top: 72 });
  // kept inside the view at the sides
  assert.equal(placeBar({ left: 0, top: 200, right: 20, bottom: 240 }, size, area).left, 8);
  assert.equal(placeBar({ left: 380, top: 200, right: 400, bottom: 240 }, size, area).left, 192);
  // a control above the selection: below it instead
  assert.deepEqual(placeBar({ left: 180, top: 200, right: 220, bottom: 240 }, size, area, [{ left: 0, top: 100, right: 400, bottom: 190 }]), { left: 100, top: 252 });
  // above and below taken: the free place nearest to the selection, never on it
  const at = placeBar({ left: 180, top: 150, right: 220, bottom: 250 }, size, area, [{ left: 0, top: 0, right: 400, bottom: 80 }, { left: 0, top: 262, right: 400, bottom: 400 }]);
  assert.ok(at.top >= 80 && at.top + 60 <= 262);
  assert.ok(at.top + 60 <= 150 || at.top >= 250);
  // nowhere free (the selection fills the view): at the bottom
  assert.deepEqual(placeBar({ left: 0, top: 0, right: 400, bottom: 400 }, size, area), { left: 100, top: 332 });
  // a view smaller than the bar
  assert.deepEqual(placeBar({ left: 0, top: 0, right: 10, bottom: 10 }, size, { width: 100, height: 40 }), { left: 8, top: 8 });
});

test('the floating Undo goes right where the deleted parts were, inside the view', () => {
  const area = { width: 400, height: 300 };
  const size = { width: 64, height: 64 };
  assert.deepEqual(centreBar({ left: 180, top: 100, right: 220, bottom: 140 }, size, area), { left: 168, top: 88 });
  assert.deepEqual(centreBar({ left: 0, top: 0, right: 10, bottom: 10 }, size, area), { left: 8, top: 8 });
  assert.deepEqual(centreBar({ left: 390, top: 290, right: 400, bottom: 300 }, size, area), { left: 328, top: 228 });
  assert.deepEqual(centreBar({ left: 0, top: 0, right: 10, bottom: 10 }, size, { width: 40, height: 40 }), { left: 8, top: 8 });
});
