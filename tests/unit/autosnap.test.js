import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nearestPlacement } from '../../public/js/autosnap.js';
import { partBox, placement } from '../../public/js/snap.js';

const brick = { w: 2, d: 4, h: 24 };
const at = (x, z) => partBox(brick, { x, y: -24, z }, 0);

test('a place that fits is used as it is', () => {
  const p = nearestPlacement({ x: 0, z: 0, surface: 0 }, brick, 0, []);
  assert.equal(p.valid, true);
  assert.equal(p.snapped, undefined);
});

test('a place that does not fit moves by whole studs to the nearest one that does', () => {
  const others = [at(0, 0)];
  assert.equal(placement({ x: 0, z: -25, surface: 0 }, brick, 0, others).valid, false);
  const p = nearestPlacement({ x: 0, z: -25, surface: 0 }, brick, 0, others);
  assert.equal(p.valid, true);
  assert.equal(p.snapped, true);
  assert.equal(p.position.y, -24);
});

test('when the studs around are all taken it stacks on top of what is in the way', () => {
  // bricks all over a 9 x 9 stud area: nothing is free within four studs
  const others = [];
  for (let x = -160; x <= 160; x += 40) for (let z = -160; z <= 160; z += 80) others.push(at(x, z));
  const p = nearestPlacement({ x: 0, z: 0, surface: 0 }, brick, 0, others);
  assert.equal(p.valid, true);
  assert.equal(p.snapped, true);
  assert.equal(p.position.y, -48);
});

test('it gives the invalid result back when nothing helps', () => {
  const p = nearestPlacement({ x: 5000, z: 0, surface: 0 }, brick, 0, []);
  assert.equal(p.valid, false);
  assert.equal(p.reason, 'outside the baseplate');
});
