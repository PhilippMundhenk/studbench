import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sizeFromBox, footprint, holeColumns, snapCentre, studCentre, partBox, overlaps, insideBaseplate, placement, moveBy, ontoPlate, setPlate, groupLanding, GROUND } from '../../public/js/snap.js';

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

test('a part whose box is wider than its studs still goes on whole studs, centred under the point (#211)', () => {
  // a plate 2 x 2 with wheel pins: the pins make its box 3 studs wide, its studs are 2 x 2
  const holder = { w: 3, d: 2, h: 8, studs: [{ x: -10, z: -10 }, { x: 10, z: -10 }, { x: -10, z: 10 }, { x: 10, z: 10 }] };
  assert.deepEqual(holeColumns(holder, 0), { x: [-10, 10], z: [-10, 10] });
  assert.deepEqual(holeColumns({ w: 3, d: 1, h: 8 }, 1), { x: [0], z: [-20, 0, 20] }); // no studs known: the box
  assert.deepEqual(snapCentre(3, -4, holder, 0), { x: 0, z: 0 }); // before: x 10, half a stud off
  assert.deepEqual(snapCentre(-9, 41, holder, 1), { x: 0, z: 40 });
  // one stud (a jumper) says nothing about the holes: the box decides
  assert.deepEqual(snapCentre(1, 1, { w: 2, d: 1, h: 8, studs: [{ x: 0, z: 0 }] }, 0), { x: 0, z: 10 });
  // a turned 2 x 4 plate on a holder: its holes on the holder's studs, nearest to the point
  const plate = { w: 4, d: 2, h: 8, studs: [-30, -10, 10, 30].flatMap((x) => [{ x, z: -10 }, { x, z: 10 }]) };
  const studs = [{ x: -10, z: -70 }, { x: 10, z: -70 }, { x: -10, z: -50 }, { x: 10, z: -50 }];
  assert.deepEqual(studCentre(2, -80, plate, 1, studs), { x: 0, z: -80 });
  assert.deepEqual(placement({ x: 3, z: -4 }, holder, 0).position, { x: 0, y: -8, z: 0 });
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

// a group moved as one (#210): three bricks 2 x 2 in a row, a brick 2 x 4 and a tile 1 x 2
const BRICK_2X2 = { w: 2, d: 2, h: 24 };
const row = (dx, dz, y = -24) => [-40, 0, 40].map((x) => partBox(BRICK_2X2, { x: x + dx, y, z: dz }, 0));
const tops = (land) => land.boxes.map((b) => b.min.y);

test('a group slid one stud lands on the baseplate, its parts are not ground for each other (#210)', () => {
  // a drag one stud sideways: the group's old places are no ground any more (the bug: one level up)
  const land = groupLanding(row(0, 20), [], { drop: true });
  assert.deepEqual([land.dy, land.valid, land.reason], [0, true, '']);
  assert.deepEqual(tops(land), [-24, -24, -24]);
  // keys: the same, at its height
  assert.deepEqual(groupLanding(row(20, 0), []).dy, 0);
});

test('a dragged group lands on the highest surface under any of its parts, keeping its shape (#210)', () => {
  const brick = partBox(BRICK_2X4, { x: 60, y: -24, z: 0 }, 0); // under the right two bricks of the row
  const land = groupLanding(row(0, 0), [brick], { drop: true });
  assert.deepEqual([land.dy, land.valid], [-24, true]);
  assert.deepEqual(tops(land), [-48, -48, -48]);
  // a stack of three, its lowest part finds the place
  const stack = [-24, -48, -72].map((y) => partBox(BRICK_2X2, { x: 60, y, z: 0 }, 0));
  assert.deepEqual(tops(groupLanding(stack, [brick], { drop: true })), [-48, -72, -96]);
  // lifted in the air (a group that floated before #210) it comes down onto the baseplate
  assert.deepEqual(groupLanding(row(0, 60, -48), [brick], { drop: true }).dy, 24);
});

test('a group slid at its height settles on what is below it and is refused as a whole on a clash (#210)', () => {
  const brick = partBox(BRICK_2X4, { x: 60, y: -24, z: 0 }, 0);
  // on the brick, slid one stud: it stays on it
  const on = groupLanding(row(20, 0, -48), [brick]);
  assert.deepEqual([on.dy, on.valid], [0, true]);
  // slid off the brick entirely: it comes down to the baseplate
  assert.deepEqual(groupLanding(row(0, 60, -48), [brick]).dy, 24);
  // slid into the brick at the brick's level: nothing moves, the reason says why
  const clash = groupLanding(row(20, 0), [brick]);
  assert.deepEqual([clash.valid, clash.reason], [false, 'it overlaps another part']);
});

test('a group may not land on a tile alone, nor beyond the baseplate (#210)', () => {
  const tile = { ...partBox(PLATE_1X2, { x: 0, y: -8, z: 10 }, 0), bare: true };
  const land = groupLanding(row(0, 0), [tile], { drop: true });
  assert.deepEqual([land.dy, land.valid, land.reason], [-8, false, 'there are no studs there to hold it']);
  // with a brick beside the tile at the same height the studs hold it
  const plate = partBox(PLATE_1X2, { x: 40, y: -8, z: 10 }, 0);
  assert.equal(groupLanding(row(0, 0), [tile, plate], { drop: true }).valid, true);
  assert.equal(groupLanding(row(300, 0), [], { drop: true }).reason, 'outside the baseplate');
});
