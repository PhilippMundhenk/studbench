// Wheels (#160): wheel holder pins, rim hubs, axle holes, tyres on rims, train wheels on bogies, and the
// stability check counting what holds them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  RIM_HUBS, RIM_RADIUS, TYRES, WHEELS, connectionPlacement, connectorsFromLdraw, connectorsOf, fits, jointsOf,
  placedConnectors, radiusFits, tyreFits,
} from '../../public/js/connections.js';
import { checkStability } from '../../public/js/stability.js';

// the lines of a plate 2 x 2 with 2 wheel pins (4600) that matter: the two wheel pins
const PLATE_4600 = [
  '0 Plate  2 x  2 with 2 Wheel Pins',
  '1 16 22 5 0 0 -1 0 1 0 0 0 0 1 wpin2.dat',
  '1 16 -22 5 0 0 1 0 1 0 0 0 0 -1 wpin2.dat',
].join('\n');
const plate = (position = { x: 0, y: -8, z: 0 }) => ({ id: 1, connectors: placedConnectors(connectorsOf('4600.dat', PLATE_4600), { position, rotation: 0 }) });
const down = (at) => ({ origin: { x: at.x, y: at.y - 300, z: at.z }, dir: { x: 0, y: 1, z: 0 } });
const pt = (c) => [c.kind, c.gender, c.at, c.axis, c.toward];

test('a plate with wheel pins has two pins along X, sticking out to both sides (wpin primitives)', () => {
  assert.deepEqual(connectorsOf('4600.dat', PLATE_4600).map(pt), [
    ['wheel', 'M', { x: 28, y: 5, z: 0 }, { x: -1, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }],
    ['wheel', 'M', { x: -28, y: 5, z: 0 }, { x: 1, y: 0, z: 0 }, { x: -1, y: 0, z: 0 }],
  ]);
  // a shorter pin (wpin5a) has its middle 4 LDU from its base
  assert.deepEqual(connectorsFromLdraw('1 16 7 21 20 0 -1 0 1 0 0 0 0 1 wpin5a.dat')[0].at, { x: 11, y: 21, z: 20 });
});

test('rim hubs: notched hub primitives, axle holes along Z (not the axle rings) and the table for rims without them', () => {
  assert.deepEqual(connectorsFromLdraw('1 16 0 0 2 1 0 0 0 0 1 0 -8 0 wpinhol2.dat').map(pt), [['wheel', 'F', { x: 0, y: 0, z: 6 }, { x: 0, y: 0, z: -1 }, undefined]]);
  assert.deepEqual(connectorsFromLdraw('1 16 0 0 8 1 0 0 0 0 1 0 10 0 wpinhole.dat')[0].at, { x: 0, y: 0, z: 3 });
  // an axle hole through a 1-stud rim, drawn as four teeth: one hole; an edge ring is no hole
  const teeth = Array.from({ length: 4 }, () => '1 16 0 0 10 1 0 0 0 0 1 0 -20 0 axlehol6.dat').join('\n');
  assert.deepEqual(connectorsFromLdraw(`${teeth}\n1 16 0 0 0 1 0 0 0 0 1 0 1 0 axlehole.dat\n1 16 0 0 0 1 0 0 0 1 0 0 0 1 axlehol2.dat`).map(pt),
    [['axle', 'F', { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -1 }, undefined]]);
  // a two-stud axle hole is two connectors
  assert.equal(connectorsFromLdraw('1 16 0 0 0 1 0 0 0 0 1 0 40 0 axlehole.dat').length, 2);
  assert.deepEqual(connectorsOf('4624.dat', '').map(pt), [
    ['wheel', 'F', { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }, undefined],
    ['tyre', 'F', { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }, { x: 0, y: 0, z: 1 }],
  ]);
  assert.equal(RIM_HUBS['30027a.dat'][0].at.z, 6);
  // a rim with a hub primitive keeps its tyre seat from the table
  assert.deepEqual(connectorsOf('30027b.dat', '1 16 0 0 2 1 0 0 0 0 1 0 -8 0 wpinhol2.dat').map((c) => c.kind), ['wheel', 'tyre']);
});

test('pins and hubs: what fits', () => {
  const c = (kind, gender, extra = {}) => ({ kind, gender, ...extra });
  assert.equal(fits(c('wheel', 'M'), c('wheel', 'F')), true);
  assert.equal(fits(c('wheel', 'M'), c('round', 'F')), true); // a rim with a Technic pin hole
  assert.equal(fits(c('round', 'M'), c('wheel', 'F')), true); // a Technic pin into a wheel hub
  assert.equal(fits(c('axle', 'M'), c('wheel', 'F')), false);
  assert.equal(fits(c('wheel', 'M'), c('axle', 'F')), false);
  assert.equal(fits(c('axle', 'M'), c('axle', 'F')), true);
  assert.equal(fits(c('train', 'M'), c('train', 'F')), true);
  assert.equal(fits(c('train', 'M'), c('wheel', 'F')), false);
  assert.equal(fits(c('tyre', 'M', { tyre: '3641.dat' }), c('wheel', 'F')), false);
});

test('a rim snaps onto the wheel pin near the pointer, turned so its axis runs along the pin', () => {
  const holder = plate();
  const found = connectionPlacement({ own: connectorsOf('4624.dat', ''), targets: [holder], ray: down({ x: 30, y: -3, z: 0 }) });
  assert.deepEqual([found.position, found.rotation, found.target], [{ x: 28, y: -3, z: 0 }, 1, 1]);
  const left = connectionPlacement({ own: connectorsOf('4624.dat', ''), rotation: 2, targets: [holder], ray: down({ x: -30, y: -3, z: 0 }) });
  assert.deepEqual([left.position, left.rotation], [{ x: -28, y: -3, z: 0 }, 3]);
});

test('a tyre goes onto its rim at the same place and turn; a wrong pair is refused', () => {
  const rim = { id: 2, connectors: placedConnectors(connectorsOf('4624.dat', ''), { position: { x: 28, y: -3, z: 0 }, rotation: 1 }) };
  const found = connectionPlacement({ own: connectorsOf('3641.dat', ''), targets: [rim], ray: down({ x: 28, y: -3, z: 0 }) });
  assert.deepEqual([found.position, found.rotation, found.target], [{ x: 28, y: -3, z: 0 }, 1, 2]);
  // the turn the user had is not kept when the tyre would face the other way
  assert.equal(connectionPlacement({ own: connectorsOf('3641.dat', ''), rotation: 3, targets: [rim], ray: down({ x: 28, y: -3, z: 0 }) }).rotation, 1);
  assert.equal(connectionPlacement({ own: connectorsOf('6015.dat', ''), targets: [rim], ray: down({ x: 28, y: -3, z: 0 }) }), null);
});

test('the pair table: kids pairs, and every pair passes the radius check', () => {
  assert.equal(tyreFits('4624.dat', '3641.dat'), true);
  assert.equal(tyreFits('30027b.dat', '30028b.dat'), true);
  assert.equal(tyreFits('6014b.dat', '6015.dat'), true);
  assert.equal(tyreFits('93594.dat', '50951.dat'), true);
  assert.equal(tyreFits('4624.dat', '6015.dat'), false); // not listed
  assert.equal(tyreFits('4624.dat', '9999.dat'), false); // no such tyre
  assert.equal(radiusFits(10, 8), true);
  assert.equal(radiusFits(10, 12), false); // the tyre would be loose
  assert.equal(radiusFits(14, 8), false); // it would not go over the rim
  for (const [tyre, { inner, rims }] of Object.entries(TYRES)) {
    for (const rim of rims) assert.ok(radiusFits(RIM_RADIUS[rim], inner), `${tyre} on ${rim}`);
    assert.ok(WHEELS[tyre][0].tyre === tyre);
  }
});

test('train wheels go on both ends of a bogie, facing outwards', () => {
  const bogie = { id: 5, connectors: placedConnectors(connectorsOf('2878.dat', ''), { position: { x: 0, y: -40, z: 0 }, rotation: 0 }) };
  const right = connectionPlacement({ own: connectorsOf('57878.dat', ''), targets: [bogie], ray: down({ x: 50, y: -6, z: 0 }) });
  assert.deepEqual([right.position, right.rotation], [{ x: 50, y: -6, z: 0 }, 3]);
  const left = connectionPlacement({ own: connectorsOf('38340.dat', ''), targets: [bogie], ray: down({ x: -50, y: -6, z: 0 }) });
  assert.deepEqual([left.position, left.rotation], [{ x: -50, y: -6, z: 0 }, 1]);
});

test('joints: a rim on a pin and a tyre on the rim hold; the stability check counts them', () => {
  const parts = [
    { id: 1, part: '4600.dat', position: { x: 0, y: -8, z: 0 }, rotation: 0 },
    { id: 2, part: '4624.dat', position: { x: 28, y: -3, z: 0 }, rotation: 1 },
    { id: 3, part: '3641.dat', position: { x: 28, y: -3, z: 0 }, rotation: 1 },
    { id: 4, part: '4624.dat', position: { x: 200, y: -50, z: 0 }, rotation: 1 },
  ];
  const own = { '4600.dat': connectorsOf('4600.dat', PLATE_4600), '4624.dat': connectorsOf('4624.dat', ''), '3641.dat': connectorsOf('3641.dat', '') };
  const joints = jointsOf(parts.map((p) => ({ id: p.id, connectors: placedConnectors(own[p.part], p) })));
  assert.deepEqual(joints, [{ a: 1, b: 2 }, { a: 2, b: 3 }]);
  const sizes = { '4600.dat': { w: 2, d: 2, h: 8 }, '4624.dat': { w: 1, d: 1, h: 10 }, '3641.dat': { w: 2, d: 2, h: 18 } };
  assert.deepEqual(checkStability(parts, (p) => sizes[p]).floating, [2, 3, 4]);
  const held = checkStability(parts, (p) => sizes[p], [...joints, { a: 1, b: 99 }]);
  assert.deepEqual(held.floating, [4]);
  assert.deepEqual(held.weak, []); // a pin is never a weak one-stud joint
});
