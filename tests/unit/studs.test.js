// Real studs and tubes from the part files (#161): a brick's studs and tubes, a tile without studs, a
// jumper's centred stud, a slope's studs only on its flat top; parts go on studs, not on tiles; the
// stability check counts the studs under a part.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PITCH, grid, partNames, studsFromLdraw } from '../../public/js/studs.js';
import { placedStuds, placement, studCentre } from '../../public/js/snap.js';
import { nearestPlacement } from '../../public/js/autosnap.js';
import { checkStability, connections, studsUnder } from '../../public/js/stability.js';

const I = '1 0 0 0 1 0 0 0 1';
// hand-written stand-ins for the lines that matter, built from the same primitives as the library's files
const BRICK_2X4 = `0 Brick 2 x 4\n1 16 0 0 0 ${I} s\\3001s01.dat`;
const BRICK_2X4_SUB = `0 ~Brick 2 x 4 without studs\n1 16 0 0 -10 ${I} stug-1x4.dat\n1 16 0 0 10 ${I} stug2-1x4.dat\n1 16 0 4 0 ${I} stug4-1x3.dat`;
const TILE = `0 Tile 1 x 2\n1 16 0 0 0 ${I} s\\3069bs01.dat`;
const TILE_SUB = '0 ~Tile 1 x 2 body\n1 16 0 8 0 20 0 0 0 -8 0 0 0 10 box5.dat';
const JUMPER = `0 Plate 1 x 2 with 1 Centre Stud\n1 16 0 4 0 1 0 0 0 -1 0 0 0 1 stud3.dat\n1 16 0 0 0 ${I} stud2.dat`;
// a slope 2 x 2: two studs on its flat top row (z = 10), the sloped half has none; a tube underneath
const SLOPE = `0 Slope 45 2 x 2\n1 16 0 0 10 ${I} stug-1x2.dat\n1 16 0 12 -10 ${I} stud4.dat`;
const pt = (list) => list.map((p) => [p.x, p.z]);

test('a brick 2 x 4: eight studs on top from stud groups in a sub-part, three tubes underneath', () => {
  const studs = studsFromLdraw(BRICK_2X4, new Map([['s/3001s01.dat', BRICK_2X4_SUB]]));
  assert.equal(studs.known, true);
  assert.deepEqual(pt(studs.top).sort((a, b) => a[0] - b[0] || a[1] - b[1]), [[-30, -10], [-30, 10], [-10, -10], [-10, 10], [10, -10], [10, 10], [30, -10], [30, 10]]);
  assert.deepEqual(studs.tubes, [{ x: -20, y: 4, z: 0 }, { x: 0, y: 4, z: 0 }, { x: 20, y: 4, z: 0 }]);
  // a stud group's rows run along z, its columns along x
  assert.deepEqual(pt(grid(2, 1)), [[0, -10], [0, 10]]);
  assert.deepEqual(pt(grid(1, 2)), [[-10, 0], [10, 0]]);
  assert.equal(PITCH, 20);
});

test('a tile has no studs on top; a jumper one in the middle; a slope only on its flat top', () => {
  assert.deepEqual(studsFromLdraw(TILE, new Map([['s/3069bs01.dat', TILE_SUB]])), { top: [], side: [], tubes: [], known: false });
  const jumper = studsFromLdraw(JUMPER);
  assert.deepEqual(pt(jumper.top), [[0, 0]]);
  assert.deepEqual(jumper.tubes, [{ x: 0, y: 4, z: 0 }]);
  assert.deepEqual(pt(studsFromLdraw(SLOPE).top), [[-10, 10], [10, 10]]);
});

test('studs that do not stand up on the top face are no studs on top: lower, upside down, sideways', () => {
  const text = [
    `1 16 0 8 0 ${I} stud.dat`, // on a lower step
    '1 16 0 0 0 1 0 0 0 -1 0 0 0 -1 stud.dat', // upside down
    '1 16 0 0 0 0 -1 0 1 0 0 0 0 1 stud.dat', // sideways
    '1 16 0 0 0 1 0 0 0 1 0 0 0 1 stug-2x2.dat', // a group of four
    '1 16 a 0 0 1 0 0 0 1 0 0 0 1 stud.dat', '1 16 0 0', // broken lines
  ].join('\n');
  const studs = studsFromLdraw(text);
  assert.equal(studs.known, true);
  assert.deepEqual(pt(studs.top), [[-10, -10], [10, -10], [-10, 10], [10, 10]]);
  assert.deepEqual(studsFromLdraw(null), { top: [], side: [], tubes: [], known: false });
});

test('the files that may hold a part\'s studs: sub-parts and parts, not primitives', () => {
  const text = [`1 16 0 0 0 ${I} s\\3665s01.dat`, `1 16 0 0 0 ${I} 3665a.dat`, `1 16 0 0 0 ${I} 73200b-f1.dat`,
    `1 16 0 0 0 ${I} 4-4cyli.dat`, `1 16 0 0 0 ${I} stud.dat`, `1 16 0 0 0 ${I} 48\\1-4edge.dat`, '0 // 3001.dat', '1 16 0'].join('\n');
  assert.deepEqual(partNames(text), ['s/3665s01.dat', '3665a.dat', '73200b-f1.dat']);
  assert.deepEqual(partNames(undefined), []);
});

test('a part goes on studs: a plate on a jumper sits half a stud over; nothing goes on a tile', () => {
  const plate = { w: 2, d: 1, h: 8 };
  // the jumper's one stud at x = 0: the plate's stud holes are at its centre ± 10
  const jumper = placedStuds({ w: 2, d: 1, h: 8, studs: [{ x: 0, z: 0 }] }, { position: { x: 0, y: -8, z: 10 }, rotation: 0 });
  assert.deepEqual(jumper, [{ x: 0, z: 10 }]);
  const on = placement({ x: 3, z: 12, surface: -8, studs: jumper }, plate, 0);
  assert.deepEqual(on.position, { x: 10, y: -16, z: 10 });
  assert.equal(on.valid, true);
  assert.deepEqual(placement({ x: -3, z: 12, surface: -8, studs: jumper }, plate, 0).position, { x: -10, y: -16, z: 10 });
  // turned a quarter: the plate runs along z
  assert.deepEqual(studCentre(1, 13, plate, 1, jumper), { x: 0, z: 20 });
  // a tile: no studs, red
  const tile = placement({ x: 0, z: 10, surface: -8, studs: [] }, plate, 0);
  assert.equal(tile.valid, false);
  assert.match(tile.reason, /no studs/);
  // unknown studs: the box rule as before
  assert.deepEqual(placement({ x: 3, z: 12, surface: -8 }, plate, 0).position, { x: 0, y: -16, z: 10 });
  assert.equal(placedStuds({ w: 1, d: 1, h: 8 }, { position: { x: 0, y: 0, z: 0 } }), undefined);
  assert.equal(placedStuds(undefined, { position: { x: 0, y: 0, z: 0 } }), undefined);
  // a placed part's studs turn with it
  assert.deepEqual(placedStuds({ studs: [{ x: 10, z: 0 }] }, { position: { x: 100, y: 0, z: 0 }, rotation: 1 }), [{ x: 100, z: -10 }]);
});

test('kids snapping keeps to the studs; on top of something in the way the box rule applies', () => {
  const plate = { w: 2, d: 1, h: 8 };
  const studs = [{ x: 0, z: 10 }];
  const blocked = [{ min: { x: 10, y: -16, z: 0 }, max: { x: 50, y: -8, z: 20 } }]; // something on the right
  const p = nearestPlacement({ x: 3, z: 12, surface: -8, studs }, plate, 0, blocked);
  assert.equal(p.valid, true);
  assert.deepEqual(p.position, { x: -10, y: -16, z: 10 });
  // a tile under the pointer and all around: red, and never placed on a tile
  const tile = nearestPlacement({ x: 0, z: 10, surface: -8, studs: [] }, plate, 0, []);
  assert.equal(tile.valid, false);
});

test('stability: the studs under a part count; a part on a tile or on a slope\'s sloped half floats', () => {
  const sizes = {
    'plate.dat': { w: 2, d: 2, h: 8 },
    'tile.dat': { w: 2, d: 2, h: 8, studs: [] },
    'slope.dat': { w: 2, d: 2, h: 24, studs: [{ x: -10, z: 10 }, { x: 10, z: 10 }] },
    'brick.dat': { w: 1, d: 1, h: 24 },
  };
  const sizeOf = (p) => sizes[p];
  const parts = [
    { id: 1, part: 'tile.dat', position: { x: 0, y: -8, z: 0 }, rotation: 0 },
    { id: 2, part: 'plate.dat', position: { x: 0, y: -16, z: 0 }, rotation: 0 }, // on the tile: floats
    { id: 3, part: 'slope.dat', position: { x: 100, y: -24, z: 0 }, rotation: 0 },
    { id: 4, part: 'brick.dat', position: { x: 110, y: -48, z: 10 }, rotation: 0 }, // on a stud of the slope
    { id: 5, part: 'brick.dat', position: { x: 110, y: -48, z: -10 }, rotation: 0 }, // over the sloped half
  ];
  const edges = connections(parts, sizeOf);
  assert.deepEqual(edges.map((e) => [e.a, e.b, e.studs]), [[0, 1, 4], [0, 3, 4], [3, 4, 1]]);
  assert.deepEqual(checkStability(parts, sizeOf).floating, [2, 5]);
  assert.equal(studsUnder({ min: { x: 0, z: 0 }, max: { x: 20, z: 20 } }, [{ x: 10, z: 10 }, { x: 20, z: 10 }, { x: -10, z: 10 }]), 1);
});
