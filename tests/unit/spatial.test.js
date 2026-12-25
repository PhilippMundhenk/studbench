import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CELL, SpatialHash } from '../../public/js/spatial.js';

const box = (x0, z0, x1, z1, y0 = -24, y1 = 0) => ({ min: { x: x0, y: y0, z: z0 }, max: { x: x1, y: y1, z: z1 } });

test('parts are found near a place, and only there', () => {
  const hash = new SpatialHash();
  assert.equal(hash.size, CELL);
  hash.set(1, box(-40, -20, 40, 20));
  hash.set(2, box(200, 200, 240, 240));
  hash.set(3, box(-40, -20, 40, 20, -48, -24)); // on top of 1
  assert.equal(hash.count, 3);
  assert.deepEqual(hash.near(box(0, 0, 20, 20)).sort(), [1, 3]);
  assert.deepEqual(hash.near(box(0, 0, 20, 20), new Set([1])), [3]);
  assert.deepEqual(hash.near(box(210, 210, 220, 220)), [2]);
  assert.deepEqual(hash.near(box(-300, -300, -280, -280)), []);
  assert.deepEqual(hash.boxesNear(box(210, 210, 220, 220)), [box(200, 200, 240, 240)]);
  assert.deepEqual(hash.box(2), box(200, 200, 240, 240));
  assert.equal(hash.box(9), null);
});

test('moving, deleting and clearing keep the cells right; a box on a cell edge is in one cell', () => {
  const hash = new SpatialHash(80);
  hash.set(1, box(0, 0, 80, 80));
  assert.deepEqual(hash.near(box(80, 0, 100, 20)), []); // touching the edge only
  hash.set(1, box(160, 0, 200, 40));
  assert.deepEqual(hash.near(box(0, 0, 40, 40)), []);
  assert.deepEqual(hash.near(box(170, 0, 180, 10)), [1]);
  hash.delete(1);
  hash.delete(1);
  assert.equal(hash.count, 0);
  assert.equal(hash._cells.size, 0);
  hash.set(2, box(0, 0, 10, 10));
  hash.clear();
  assert.deepEqual(hash.near(box(0, 0, 10, 10)), []);
});

test('a ray finds the parts in the cells it crosses, nearest cells first, and no others (#174)', () => {
  const hash = new SpatialHash(80);
  assert.deepEqual(hash.alongRay({ x: 0, y: -100, z: 0 }, { x: 1, y: 0, z: 0 }), []); // nothing filed
  hash.set(1, box(0, 0, 40, 40));
  hash.set(2, box(400, 0, 440, 40));
  hash.set(3, box(0, 400, 40, 440));
  hash.set(4, box(800, 800, 840, 840));
  assert.deepEqual(hash.extent(), { x0: 0, x1: 10, z0: 0, z1: 10 });
  // along X from the left, and back from the right: nearest first
  assert.deepEqual(hash.alongRay({ x: -500, y: -100, z: 20 }, { x: 1, y: 0, z: 0 }), [1, 2]);
  assert.deepEqual(hash.alongRay({ x: 1000, y: -100, z: 20 }, { x: -1, y: 0.2, z: 0 }), [2, 1]);
  // straight down: only the cell under it and the cells around it
  assert.deepEqual(hash.alongRay({ x: 20, y: -500, z: 20 }, { x: 0, y: 1, z: 0 }), [1]);
  assert.deepEqual(hash.alongRay({ x: 20, y: -500, z: 20 }, { x: 0, y: 1, z: 0 }, 0), [1]);
  // a diagonal across the model
  assert.deepEqual(hash.alongRay({ x: -500, y: -100, z: -500 }, { x: 1, y: 0.5, z: 1 }), [1, 4]);
  // beside the cells in use, or pointing away from them
  assert.deepEqual(hash.alongRay({ x: -500, y: -100, z: 5000 }, { x: 1, y: 0, z: 0 }), []);
  assert.deepEqual(hash.alongRay({ x: 5000, y: -100, z: 5000 }, { x: 0, y: 1, z: 0 }), []);
  assert.deepEqual(hash.alongRay({ x: -500, y: -100, z: 20 }, { x: -1, y: 0, z: 0 }), []);
  // from inside the model, one way only
  assert.deepEqual(hash.alongRay({ x: 20, y: -100, z: 20 }, { x: -1, y: 0, z: 0 }), [1]);
  // the extent follows changes
  hash.delete(4);
  assert.deepEqual(hash.extent(), { x0: 0, x1: 5, z0: 0, z1: 5 });
  hash.clear();
  assert.equal(hash.extent(), null);
});
