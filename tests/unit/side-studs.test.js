// Side studs (#166): studs pointing sideways from the part files (a brick with a stud on its side, a
// headlight brick, a bracket), a part on its side with a stud hole on them, Turn rolling it, the joint in
// the stability check.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { facing, holes, onSideStud, placedSideStuds, sideJoints, studsFromLdraw } from '../../public/js/studs.js';
import { rotationMatrix } from '../../public/js/model.js';
import { checkStability } from '../../public/js/stability.js';

const I = '1 0 0 0 1 0 0 0 1';
const FRONT = '1 0 0 0 0 -1 0 1 0'; // a stud turned to point to the front (-z)
// hand-written stand-ins for the lines that matter
const STUD_ON_SIDE = `0 Brick 1 x 1 with Stud on 1 Side\n1 16 0 0 0 ${I} stud.dat\n1 16 0 10 -10 ${FRONT} stud.dat`; // 87087
const HEADLIGHT = `0 Brick 1 x 1 with Headlight\n1 16 0 0 0 ${I} stud.dat\n1 16 0 10 -6 ${FRONT} stud2.dat`; // 4070
const BRACKET = `0 Bracket 1 x 2 - 1 x 2 Up\n1 16 0 0 0 ${I} stug-1x2.dat\n1 16 0 8 -10 ${FRONT} stug-1x2.dat`; // 99780
const ids = (list) => list.map(({ x, y, z, dir }) => [x, y, z, dir.x, dir.y, dir.z]);

test('side studs: the stud pointing sideways, also in a stud group; studs on top stay on top', () => {
  const brick = studsFromLdraw(STUD_ON_SIDE);
  assert.deepEqual(brick.top, [{ x: 0, y: 0, z: 0 }]);
  assert.deepEqual(ids(brick.side), [[0, 10, -10, 0, 0, -1]]);
  assert.deepEqual(ids(studsFromLdraw(HEADLIGHT).side), [[0, 10, -6, 0, 0, -1]]);
  const bracket = studsFromLdraw(BRACKET);
  assert.deepEqual(bracket.top.length, 2);
  assert.deepEqual(ids(bracket.side), [[-10, 8, -10, 0, 0, -1], [10, 8, -10, 0, 0, -1]]);
  // turned with the part
  assert.deepEqual(ids(placedSideStuds(brick.side, { position: { x: 10, y: -24, z: 10 }, rotation: 1 })), [[0, -14, 10, -1, 0, 0]]);
  assert.deepEqual(placedSideStuds(undefined, { position: { x: 0, y: 0, z: 0 } }), []);
});

test('a part faces a side stud in four ways, its bottom against it; its stud holes', () => {
  for (const dir of [{ x: 0, y: 0, z: -1 }, { x: 1, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }, { x: -1, y: 0, z: 0 }]) {
    const ways = facing(dir);
    assert.equal(ways.length, 4, JSON.stringify(dir));
    for (const { rotation, tilt } of ways) {
      const m = rotationMatrix(rotation, 0, tilt);
      assert.deepEqual([m[1], m[4], m[7]].map((n) => n + 0), [-dir.x + 0, 0, -dir.z + 0]);
    }
  }
  assert.deepEqual(holes({ w: 2, d: 1, h: 8 }), [{ x: -10, y: 8, z: 0 }, { x: 10, y: 8, z: 0 }]);
});

test('a tile on a brick\'s side stud: on its side in front of the brick; Turn rolls it; held there', () => {
  const brick = { id: 1, part: '87087.dat', position: { x: 10, y: -24, z: 10 }, rotation: 0 };
  const [stud] = placedSideStuds(studsFromLdraw(STUD_ON_SIDE).side, brick);
  const tile = { w: 1, d: 1, h: 8 };
  const on = onSideStud(stud, tile);
  assert.deepEqual(on, { position: { x: 10, y: -14, z: -8 }, rotation: 0, tilt: 2 });
  // Turn: the next of the four ways round, the hole still on the stud
  const rolled = onSideStud(stud, tile, 1);
  assert.deepEqual([rolled.position, rolled.tilt], [{ x: 10, y: -14, z: -8 }, 3]);
  assert.deepEqual(onSideStud(stud, tile, 5), onSideStud(stud, tile, 1));
  // a plate 1 x 2: the hole nearer the pointer goes on the stud
  const plate = { w: 2, d: 1, h: 8 };
  const left = onSideStud(stud, plate, 0, { x: 0, y: -14, z: -4 });
  const right = onSideStud(stud, plate, 0, { x: 20, y: -14, z: -4 });
  assert.deepEqual([left.position.x, right.position.x], [0, 20]);
  // the joint: the tile is held by the brick, nothing floats
  const placed = { id: 2, part: '3070b.dat', ...on };
  const sides = { '87087.dat': studsFromLdraw(STUD_ON_SIDE).side };
  const sizes = { '87087.dat': { w: 1, d: 1, h: 24 }, '3070b.dat': tile };
  const joints = sideJoints([brick, placed], (p) => sides[p], (p) => sizes[p]);
  assert.deepEqual(joints, [{ a: 1, b: 2 }]);
  assert.deepEqual(checkStability([brick, placed], (p) => sizes[p], joints).floating, []);
  assert.deepEqual(checkStability([brick, placed], (p) => sizes[p]).floating, [2]);
  // not held: an upright part there, a part elsewhere, no side studs at all
  assert.deepEqual(sideJoints([brick, { ...placed, tilt: 0 }], (p) => sides[p], (p) => sizes[p]), []);
  assert.deepEqual(sideJoints([brick, { ...placed, position: { x: 50, y: -14, z: -8 } }], (p) => sides[p], (p) => sizes[p]), []);
  assert.deepEqual(sideJoints([brick, placed], () => [], (p) => sizes[p]), []);
  assert.deepEqual(sideJoints([brick, placed, { id: 3, part: 'x.dat', position: { x: 0, y: 0, z: 0 }, tilt: 2 }], (p) => sides[p], (p) => sizes[p]), [{ a: 1, b: 2 }]);
});
