import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STUD, PLATE, BRICK, BASEPLATE_STUDS, ldrawToThree, threeToLdraw, studsToLdu, studCentres } from '../../public/js/coords.js';

test('LDraw units: stud pitch 20, plate 8, brick 24 (three plates), baseplate 32 studs', () => {
  assert.equal(STUD, 20);
  assert.equal(PLATE, 8);
  assert.equal(BRICK, 3 * PLATE);
  assert.equal(BASEPLATE_STUDS, 32);
  assert.equal(studsToLdu(32), 640);
});

test('LDraw -Y up becomes three.js +Y up, and Z flips', () => {
  assert.deepEqual(ldrawToThree({ x: 10, y: -24, z: 20 }), { x: 10, y: 24, z: -20 });
  assert.deepEqual(ldrawToThree({ x: 0, y: 0, z: 0 }), { x: 0, y: 0, z: 0 });
});

test('the conversion is its own inverse', () => {
  const p = { x: 3, y: 5, z: -7 };
  assert.deepEqual(threeToLdraw(ldrawToThree(p)), p);
});

test('stud centres are centred on the origin, 20 LDU apart', () => {
  const two = studCentres(2, 1);
  assert.deepEqual(two, [{ x: -10, y: 0, z: 0 }, { x: 10, y: 0, z: 0 }]);
  const all = studCentres(BASEPLATE_STUDS, BASEPLATE_STUDS);
  assert.equal(all.length, 1024);
  assert.deepEqual(all[0], { x: -310, y: 0, z: -310 });
  assert.deepEqual(all.at(-1), { x: 310, y: 0, z: 310 });
  assert.deepEqual(studCentres(1, 1), [{ x: 0, y: 0, z: 0 }]);
});
