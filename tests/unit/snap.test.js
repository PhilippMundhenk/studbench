import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sizeFromBox, footprint, snapCentre, partBox, overlaps, insideBaseplate, placement, moveBy, ontoPlate, setPlate, GROUND } from '../../public/js/snap.js';

const BRICK_2X4 = { w: 4, d: 2, h: 24 };
const PLATE_1X2 = { w: 2, d: 1, h: 8 };
const BRICK_1X1 = { w: 1, d: 1, h: 24 };

test('the size comes from the bounding box, studs on top left out', () => {
  assert.deepEqual(sizeFromBox({ min: { x: -40, y: -4, z: -20 }, max: { x: 40, y: 24, z: 20 } }), BRICK_2X4);
  assert.deepEqual(sizeFromBox({ min: { x: -20, y: -4, z: -10 }, max: { x: 20, y: 8, z: 10 } }), PLATE_1X2);
  assert.deepEqual(sizeFromBox({ min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 0, z: 1 } }), { w: 1, d: 1, h: 1 });
});

test('a quarter turn swaps width and depth', () => {
  assert.deepEqual(footprint(BRICK_2X4, 0), { w: 4, d: 2 });
  assert.deepEqual(footprint(BRICK_2X4, 1), { w: 2, d: 4 });
  assert.deepEqual(footprint(BRICK_2X4, 3), { w: 2, d: 4 });
  assert.deepEqual(footprint(BRICK_2X4, 2), { w: 4, d: 2 });
});

test('centres snap onto studs for odd sizes and between studs for even sizes', () => {
  assert.deepEqual(snapCentre(3, -4, BRICK_2X4, 0), { x: 0, z: 0 });
  assert.deepEqual(snapCentre(3, -4, BRICK_1X1, 0), { x: 10, z: -10 });
  assert.deepEqual(snapCentre(29, 12, PLATE_1X2, 0), { x: 20, z: 10 });
  assert.deepEqual(snapCentre(29, 12, PLATE_1X2, 1), { x: 30, z: 20 });
  assert.ok(Object.is(snapCentre(-4, -4, BRICK_2X4, 0).x, 0)); // never -0
});

test('boxes, overlaps and the baseplate edge', () => {
  const box = partBox(BRICK_2X4, { x: 0, y: -24, z: 0 }, 0);
  assert.deepEqual(box, { min: { x: -40, y: -24, z: -20 }, max: { x: 40, y: 0, z: 20 } });
  assert.deepEqual(partBox(BRICK_2X4, { x: 0, y: -24, z: 0 }, 1).max, { x: 20, y: 0, z: 40 });
  const beside = partBox(BRICK_2X4, { x: 80, y: -24, z: 0 }, 0);
  const onTop = partBox(BRICK_2X4, { x: 0, y: -48, z: 0 }, 0);
  const half = partBox(BRICK_2X4, { x: 40, y: -24, z: 0 }, 0);
  assert.equal(overlaps(box, beside), false); // touching
  assert.equal(overlaps(box, onTop), false);
  assert.equal(overlaps(box, half), true);
  assert.equal(insideBaseplate(box), true);
  assert.equal(insideBaseplate(partBox(BRICK_2X4, { x: 300, y: -24, z: 0 }, 0)), false);
  assert.equal(insideBaseplate(partBox(BRICK_2X4, { x: 0, y: -24, z: -310 }, 0)), false);
  assert.equal(insideBaseplate(partBox(BRICK_2X4, { x: 280, y: -24, z: 300 }, 0)), true); // at the edge
});

test('placement stands the part on the surface and says why it cannot go there', () => {
  const first = placement({ x: 5, z: 5 }, BRICK_2X4, 0);
  assert.deepEqual(first.position, { x: 0, y: -24, z: 0 });
  assert.equal(first.valid, true);
  assert.equal(first.reason, '');
  const stacked = placement({ x: 0, z: 0, surface: -24 }, PLATE_1X2, 0, [first.box]);
  assert.deepEqual(stacked.position, { x: 0, y: -32, z: 10 });
  assert.equal(stacked.valid, true);
  const clash = placement({ x: 30, z: 0 }, BRICK_2X4, 0, [first.box]);
  assert.equal(clash.valid, false);
  assert.equal(clash.reason, 'it overlaps another part');
  const outside = placement({ x: 400, z: 0 }, BRICK_2X4, 0, [first.box]);
  assert.equal(outside.reason, 'outside the baseplate');
});

test('moveBy moves whole studs at the same height', () => {
  const moved = moveBy({ x: 0, y: -24, z: 0 }, 1, -2, BRICK_2X4, 0);
  assert.deepEqual(moved.position, { x: 20, y: -24, z: -40 });
  assert.equal(moved.valid, true);
  const blocked = moveBy({ x: 0, y: -24, z: 0 }, 1, 0, BRICK_2X4, 0, [partBox(BRICK_2X4, { x: 80, y: -24, z: 0 }, 0)]);
  assert.equal(blocked.valid, false);
});

test('a point beyond the baseplate comes onto its nearest edge and says so (#151)', () => {
  setPlate({ width: 32, depth: 16, none: false });
  assert.deepEqual(ontoPlate(100, -40), { x: 100, z: -40, off: false });
  assert.deepEqual(ontoPlate(-1670, 730), { x: -320, z: 160, off: true });
  assert.deepEqual(ontoPlate(320, -160), { x: 320, z: -160, off: false }); // on the edge is still on it
  setPlate({ width: 32, depth: 16, none: true });
  assert.deepEqual(ontoPlate(-1670, 730), { x: -1600, z: 730, off: true }); // without a plate: the ground's edge
  assert.equal((GROUND * 20) / 2, 1600);
  setPlate({ width: 32, depth: 32, none: false });
});
