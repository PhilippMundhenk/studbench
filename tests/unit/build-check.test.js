import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TOLERANCE, matches, progress, toPlace } from '../../public/js/build-check.js';

const at = (part, colour, x, y = -24, z = 0, rotation = 0) => ({ part, colour, position: { x, y, z }, rotation });
const STEPS = [
  [at('3001.dat', 4, 0), at('3001.dat', 4, 80)],
  [at('3003.dat', 1, 0, -48, 0, 1)],
  [at('3023.dat', 14, 40, -56)],
];

test('a placed part matches by part, colour, place (within the tolerance) and turn', () => {
  const target = at('3001.dat', 4, 0, -24, 0, 1);
  assert.equal(matches(target, at('3001.dat', 4, TOLERANCE, -24, -TOLERANCE, 1)), true);
  assert.equal(matches(target, at('3001.dat', 4, 0, -24, 0, 5)), true); // five quarter turns are one
  assert.equal(matches(target, at('3001.dat', 4, TOLERANCE + 1, -24, 0, 1)), false);
  assert.equal(matches(target, at('3001.dat', 1, 0, -24, 0, 1)), false);
  assert.equal(matches(target, at('3003.dat', 4, 0, -24, 0, 1)), false);
  assert.equal(matches(target, at('3001.dat', 4, 0, -24, 0, 0)), false);
  assert.equal(matches({ ...target, swing: 45 }, at('3001.dat', 4, 0, -24, 0, 1)), false); // a door half open
  assert.equal(matches({ ...target, tilt: 1 }, at('3001.dat', 4, 0, -24, 0, 1)), false); // upside down (#164)
  assert.equal(matches({ ...target, tilt: 1 }, { ...at('3001.dat', 4, 0, -24, 0, 1), tilt: 1 }), true);
  assert.equal(matches({ part: 'a', colour: 1, position: { x: 0, y: 0, z: 0 } }, { part: 'a', colour: 1, position: { x: 0, y: 0, z: 0 }, rotation: -4 }), true);
});

test('progress: the first step not complete, what is missing there, and what is wrong', () => {
  assert.deepEqual(progress(STEPS, []), { step: 0, missing: STEPS[0], wrong: [], done: false });
  const one = at('3001.dat', 4, 80);
  assert.deepEqual(progress(STEPS, [one]), { step: 0, missing: [STEPS[0][0]], wrong: [], done: false });
  const first = [at('3001.dat', 4, 0), one];
  assert.deepEqual(progress(STEPS, first), { step: 1, missing: STEPS[1], wrong: [], done: false });
  // a part of a later step, a wrong colour: wrong; the steps do not go on
  const early = at('3023.dat', 14, 40, -56);
  const blue = at('3001.dat', 1, 200);
  const r = progress(STEPS, [...first, early, blue]);
  assert.equal(r.step, 1);
  assert.deepEqual(r.wrong, [early, blue]);
  const all = [...first, at('3003.dat', 1, 0, -48, 0, 1), early];
  assert.deepEqual(progress(STEPS, all), { step: 3, missing: [], wrong: [], done: true });
  assert.equal(progress(STEPS, [...all, blue]).done, false); // every step built, one part too many
  // two parts of the same kind: each counts once
  assert.deepEqual(progress([[at('3001.dat', 4, 0), at('3001.dat', 4, 0)]], [at('3001.dat', 4, 0)]).missing.length, 1);
});

test('the parts still to place, counted per part and colour with the first one\'s turn', () => {
  assert.deepEqual(toPlace([at('3001.dat', 4, 0, -24, 0, 1), at('3001.dat', 4, 80), at('3023.dat', 14, 0)]), [
    { part: '3001.dat', colour: 4, count: 2, rotation: 1, tilt: 0 },
    { part: '3023.dat', colour: 14, count: 1, rotation: 0, tilt: 0 },
  ]);
  assert.deepEqual(toPlace([{ part: 'a', colour: 1, position: { x: 0, y: 0, z: 0 } }]), [{ part: 'a', colour: 1, count: 1, rotation: 0, tilt: 0 }]);
  assert.deepEqual(toPlace([{ ...at('3001.dat', 4, 0), tilt: 3 }]), [{ part: '3001.dat', colour: 4, count: 1, rotation: 0, tilt: 3 }]);
});
