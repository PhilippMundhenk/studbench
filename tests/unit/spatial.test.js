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
