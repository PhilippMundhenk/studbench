import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkStability, connections, sharedStuds } from '../../public/js/stability.js';
import { stabilityLines } from '../../public/js/stability-panel.js';

const SIZES = { 'brick.dat': { w: 4, d: 2, h: 24 }, 'plate.dat': { w: 2, d: 1, h: 8 }, 'one.dat': { w: 1, d: 1, h: 8 } };
const sizeOf = (part) => SIZES[part];
let next = 1;
const at = (part, x, y, z, rotation = 0) => ({ id: next++, part, colour: 4, position: { x, y, z }, rotation });

test('shared studs of two footprints', () => {
  const box = (x0, z0, x1, z1) => ({ min: { x: x0, y: 0, z: z0 }, max: { x: x1, y: 0, z: z1 } });
  assert.equal(sharedStuds(box(0, 0, 80, 40), box(40, 20, 120, 60)), 2);
  assert.equal(sharedStuds(box(0, 0, 40, 40), box(40, 0, 80, 40)), 0); // side by side
  assert.equal(sharedStuds(box(0, 0, 40, 40), box(0, 0, 40, 40)), 4);
});

test('a model held by studs has no problems; parts on the plate, stacked and offset count', () => {
  next = 1;
  const parts = [at('brick.dat', 0, -24, 0), at('brick.dat', 40, -48, 0), at('plate.dat', 60, -56, 0, 1)];
  const edges = connections(parts, sizeOf);
  assert.deepEqual(edges.map((e) => [e.a, e.b, e.studs]), [[0, 1, 8], [1, 2, 4], [2, 3, 2]]);
  assert.deepEqual(checkStability(parts, sizeOf), { floating: [], weak: [] });
});

test('floating parts: in the air, or side by side without studs; unknown sizes are not checked', () => {
  next = 1;
  const parts = [at('brick.dat', 0, -24, 0), at('brick.dat', 200, -100, 0), at('brick.dat', 80, -24, 0), at('plate.dat', 80, -32, 0), at('mystery.dat', 0, -200, 0)];
  // 3 stands next to 1 on the plate (held); 4 is on 3; 2 floats
  assert.deepEqual(checkStability(parts, sizeOf).floating, [2]);
  const beside = [at('brick.dat', 0, -24, 0), at('plate.dat', 60, -32, 0)];
  // the plate's bottom (-24) is the brick's top, but x 40..80 shares no stud with -40..40
  assert.deepEqual(checkStability(beside, sizeOf).floating, [beside[1].id]);
});

test('weak joints: a single stud that holds parts; a loop of single studs is not weak', () => {
  next = 1;
  const base = at('brick.dat', 0, -24, 0);
  const parts = [base, at('one.dat', 30, -32, 10), at('brick.dat', 30, -56, 10)];
  const result = checkStability(parts, sizeOf);
  assert.deepEqual(result.floating, []);
  // the 1 x 1 plate holds on to the brick by one stud, and the brick on top of it by one stud
  assert.deepEqual(result.weak.map((w) => [w.a, w.b, w.falls]), [[base.id, 2, [2, 3]], [2, 3, [3]]]);
  assert.deepEqual(checkStability([at('one.dat', 10, -8, 10)], sizeOf).weak.map((w) => w.a), [0]);
  // a brick on two 1 x 1 plates: every joint is one stud, but none alone lets anything fall
  const bridge = [at('one.dat', -30, -8, 10), at('one.dat', 30, -8, 10), at('brick.dat', 0, -32, 0)];
  assert.deepEqual(checkStability(bridge, sizeOf), { floating: [], weak: [] });
});

test('the lines say what is wrong in plain words', () => {
  const parts = new Map([[1, { part: '3001.dat', colour: 4 }], [2, { part: '3023.dat', colour: 1 }], [3, { part: '3024.dat', colour: 15 }]]);
  const lines = stabilityLines({ floating: [1], weak: [{ a: 1, b: 2, falls: [2] }, { a: 0, b: 3, falls: [3, 2] }] }, (id) => parts.get(id));
  assert.deepEqual(lines.map((l) => [l.id, l.kind]), [[1, 'floats'], [2, 'weak'], [3, 'weak']]);
  assert.match(lines[0].text, /^Brick 2 x 4, Red floats: no studs hold it/);
  assert.match(lines[1].text, /holds on to Brick 2 x 4, Red by a single stud; 1 part would come off\.$/);
  assert.match(lines[2].text, /stands on the baseplate on a single stud; 2 parts would come off\.$/);
});
