// Turning parts in every direction (#164, ADR 0009): the 24 axis-aligned orientations as a turn about
// the vertical axis and a tilt, Tip over, mirroring, LDraw round trip, boxes after tilting, stability.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Model, TILTS, mirroredTurn, multiplyMatrix, rotationMatrix, tipped, turnOf } from '../../public/js/model.js';
import { parseLdraw, writeLdr } from '../../public/js/ldraw-io.js';
import { orientedSize, partBox, placement } from '../../public/js/snap.js';
import { checkStability } from '../../public/js/stability.js';

const det = (m) => m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6]) + m[2] * (m[3] * m[7] - m[4] * m[6]);
const transpose = (m) => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
const ALL = Array.from({ length: 24 }, (_, i) => ({ rotation: i % 4, tilt: Math.floor(i / 4) }));

test('24 orientations: turns about Y times six tilts, every one a different proper rotation, each found again', () => {
  assert.equal(TILTS.length, 6);
  const seen = new Set();
  for (const { rotation, tilt } of ALL) {
    const m = rotationMatrix(rotation, 0, tilt);
    assert.equal(det(m), 1, `${rotation} ${tilt}`);
    assert.deepEqual(multiplyMatrix(m, transpose(m)), [1, 0, 0, 0, 1, 0, 0, 0, 1]);
    assert.ok(m.every((v) => [-1, 0, 1].includes(v)), 'axis-aligned');
    seen.add(m.join(' '));
    assert.deepEqual(turnOf(m), { rotation, swing: 0, ...(tilt ? { tilt } : {}) });
    // also half turned by 45 degrees about the vertical axis
    assert.deepEqual(turnOf(rotationMatrix(rotation, 45, tilt)), { rotation, swing: 45, ...(tilt ? { tilt } : {}) });
  }
  assert.equal(seen.size, 24);
  // the tilts: upside down, and on its side with its top (-y) to the front (-z)
  assert.deepEqual(TILTS[1], [1, 0, 0, 0, -1, 0, 0, 0, -1]);
  assert.deepEqual(TILTS[2], [1, 0, 0, 0, 0, -1, 0, 1, 0]);
  assert.equal(turnOf([0.985, 0, 0.174, 0, 1, 0, -0.174, 0, 0.985]), null); // 10 degrees: no step of 7.5 (#165)
  assert.deepEqual(turnOf(90), { rotation: 1, swing: 0 });
});

test('Tip over: a quarter turn about X, four bring it back; mirroring keeps the part an orientation', () => {
  let o = { rotation: 0, tilt: 0 };
  const path = [];
  for (let i = 0; i < 4; i += 1) {
    o = tipped(o);
    path.push(`${o.rotation} ${o.tilt}`);
  }
  assert.deepEqual(path, ['0 2', '0 1', '2 4', '0 0']);
  // from every orientation, tipping four times comes back
  for (const start of ALL) {
    let p = start;
    for (let i = 0; i < 4; i += 1) p = tipped(p);
    assert.deepEqual(p, { ...start, swing: 0 });
  }
  assert.equal(tipped({ rotation: 0, swing: 45 }), null); // a door half open
  assert.deepEqual(tipped({}), { rotation: 0, swing: 0, tilt: 2 });
  // mirroring: an upright turn as before (4 - rotation), a door half open (3 - rotation), every tilt
  assert.deepEqual(mirroredTurn({ rotation: 1 }), { rotation: 3, swing: 0, tilt: 0 });
  assert.deepEqual(mirroredTurn({ rotation: 1, swing: 45 }), { rotation: 2, swing: 45, tilt: 0 });
  for (const p of ALL) assert.ok(mirroredTurn(p), `${p.rotation} ${p.tilt}`);
  assert.deepEqual(mirroredTurn({}), { rotation: 0, swing: 0, tilt: 0 });
});

test('the model keeps a tilt (absent when upright) and refuses others', () => {
  const model = new Model();
  assert.equal(model.add({ part: '3001.dat', colour: 4, position: { x: 0, y: -20, z: 0 }, tilt: 2 }).tilt, 2);
  assert.equal('tilt' in model.add({ part: '3001.dat', colour: 4, position: { x: 0, y: 0, z: 0 } }), false);
  assert.equal('tilt' in model.update(1, { tilt: 0 }), false);
  for (const tilt of [-1, 6, 1.5, '2']) assert.throws(() => model.add({ part: '3001.dat', colour: 4, position: { x: 0, y: 0, z: 0 }, tilt }), /tilt/);
});

test('LDraw: every orientation is written as its matrix and read back the same', () => {
  const parts = ALL.map(({ rotation, tilt }, i) => ({ part: '3001.dat', colour: 4, position: { x: i * 100, y: -20, z: 10 }, rotation, ...(tilt ? { tilt } : {}) }));
  const text = writeLdr(parts, { name: 'All ways', today: '2026-12-25' });
  assert.match(text, /^1 4 100 -20 10 0 0 1 0 1 0 -1 0 0 3001\.dat$/m); // a quarter turn about Y
  assert.match(text, /^1 4 800 -20 10 1 0 0 0 0 -1 0 1 0 3001\.dat$/m); // on its side
  const back = parseLdraw(text);
  assert.deepEqual(back.skipped, []);
  assert.deepEqual(back.parts.map(({ part, colour, position, rotation, tilt }) => ({ part, colour, position, rotation, ...(tilt ? { tilt } : {}) })), parts);
});

test('boxes after tilting: a brick 2 x 4 on its side, on its end and upside down', () => {
  const brick = { w: 4, d: 2, h: 24, studs: [{ x: 10, y: 0, z: 10 }] };
  assert.equal(orientedSize(brick, 0), brick);
  assert.equal(orientedSize(undefined, 2), undefined);
  // on its side: 80 wide, 40 high (y -20 to 20), 24 deep behind the origin; no studs on top
  assert.deepEqual(orientedSize(brick, 2), { w: 4, d: 1, h: 20, ox: 0, oz: 12, hx: 40, hz: 12, top: -20, studs: [] });
  // rolled a quarter first: standing on its end, 80 high
  assert.deepEqual(orientedSize(brick, 3), { w: 2, d: 1, h: 40, ox: 0, oz: 12, hx: 20, hz: 12, top: -40, studs: [] });
  // upside down: the body above the origin
  assert.deepEqual(orientedSize(brick, 1), { w: 4, d: 2, h: 0, ox: 0, oz: 0, hx: 40, hz: 20, top: -24, studs: [] });
  // placed on the baseplate on its side, turned a quarter: the box stands on y = 0
  const side = orientedSize(brick, 2);
  const placed = placement({ x: 0, z: 0, surface: 0 }, side, 1);
  assert.equal(placed.position.y, -20);
  assert.deepEqual(partBox(side, placed.position, 1), { min: { x: placed.position.x + 0, y: -40, z: placed.position.z - 40 }, max: { x: placed.position.x + 24, y: 0, z: placed.position.z + 40 } });
  assert.equal(placed.valid, true);
});

test('stability: a part on its side or upside down holds nothing by studs and is held by none', () => {
  const sizes = { '3001.dat': { w: 4, d: 2, h: 24, studs: [{ x: -30, y: 0, z: -10 }, { x: 30, y: 0, z: 10 }] } };
  const parts = [
    { id: 1, part: '3001.dat', position: { x: 0, y: -24, z: 0 }, rotation: 0 },
    { id: 2, part: '3001.dat', position: { x: 0, y: -44, z: 0 }, rotation: 0, tilt: 2 }, // on its side on the brick
    { id: 3, part: '3001.dat', position: { x: 200, y: -24, z: 0 }, rotation: 0 },
    { id: 4, part: '3001.dat', position: { x: 200, y: -48, z: 0 }, rotation: 0 }, // upright on a brick
  ];
  assert.deepEqual(checkStability(parts, (p) => sizes[p]).floating, [2]);
});
