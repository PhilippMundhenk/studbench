import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HINGES } from '../../public/js/hinges.js';
import {
  CURATED, connectionPlacement, connectorsFromLdraw, connectorsOf, fits, parallel, placeConnector, placedConnectors,
  rayDistance, snapCylinder, subpartNames,
} from '../../public/js/connections.js';

const hole = (at, axis) => ({ kind: 'round', gender: 'F', at, axis });

test('Technic holes come from the LDraw hole primitives: two peg hole ends on a line are one hole', () => {
  const brick = [
    '0 Technic Brick 1 x 2 with Hole',
    '1 16 0 10 10 1 0 0 0 0 1 0 -1 0 peghole.dat',
    '1 16 0 10 -10 1 0 0 0 0 1 0 1 0 PEGHOLE.DAT',
    '1 16 0 0 0 1 0 0 0 1 0 0 0 1 stud.dat',
  ].join('\r\n');
  assert.deepEqual(connectorsFromLdraw(brick), [hole({ x: 0, y: 10, z: 0 }, { x: 0, y: 0, z: -1 })]);
  // a single end stays where it is
  assert.deepEqual(connectorsFromLdraw('1 16 0 10 10 1 0 0 0 0 1 0 -1 0 peghole.dat').map((c) => c.at), [{ x: 0, y: 10, z: 10 }]);
});

test('holes in sub-parts are found through the sub-part references, moved and turned', () => {
  const beam = '0 Technic Beam 3\n1 16 0 0 0 1 0 0 0 1 0 0 0 1 s\\32523s01.dat\n1 16 0 0 0 1 0 0 0 1 0 0 0 1 x 0\n1 16 a';
  assert.deepEqual(subpartNames(beam), ['s/32523s01.dat']);
  assert.deepEqual(subpartNames(null), []);
  const sub = '1 16 0 0 0 1 0 0 0 1 0 0 0 1 beamhole.dat\n1 16 0 0 20 1 0 0 0 1 0 0 0 1 connhole.dat';
  const found = connectorsFromLdraw(beam, new Map([['s/32523s01.dat', sub]]));
  assert.deepEqual(found.map((c) => [c.at.z, c.axis.y, c.kind, c.gender]), [[0, 1, 'round', 'F'], [20, 1, 'round', 'F']]);
  assert.deepEqual(connectorsFromLdraw(beam), []);
});

test("LDCad's SNAP_CYL lines are read: gender, sections, position, orientation, centre", () => {
  const axleHole = snapCylinder(' [gender=F] [caps=none] [secs=A 6 20] [center=true] [pos=0 0 0] [ori=1 0 0 0 0 1 0 -1 0]');
  assert.deepEqual(axleHole.map((c) => [c.kind, c.gender, c.at.z, c.axis.z]), [['axle', 'F', 0, -1]]);
  const pin = snapCylinder('[gender=M] [secs=R 8 2 R 6 38] [pos=0 0 0]');
  assert.deepEqual(pin.map((c) => [c.kind, c.gender, c.at.y]), [['round', 'M', 10], ['round', 'M', 30]]);
  const plain = snapCylinder('[pos=1 2] [ori=x]'); // broken values: the defaults
  assert.deepEqual(plain.map((c) => [c.gender, c.at]), [['M', { x: 0, y: 0, z: 0 }]]);
  const part = '0 !LDCAD SNAP_CYL [gender=F] [secs=R 8 20] [center=true] [pos=0 10 0]\n1 16 10 0 0 1 0 0 0 1 0 0 0 1 s/a.dat';
  const found = connectorsFromLdraw(part, new Map([['s/a.dat', '0 !LDCAD SNAP_CYL [gender=F] [secs=R 8 20] [center=true]']]));
  assert.deepEqual(found.map((c) => c.at), [{ x: 0, y: 10, z: 0 }, { x: 10, y: 0, z: 0 }]);
});

test('parts without connection data use the curated table', () => {
  assert.equal(connectorsOf('3673.dat', '0 Technic Pin').length, 2); // nothing in the file: the table
  assert.equal(connectorsOf('3673.dat', '0 Technic Pin\n1 16 0 0 0 0 1 0 0 0 -1 -1 0 0 connect.dat').length, 1); // one pin half in the file (#168)
  assert.deepEqual(CURATED['3705.dat'].map((c) => c.at.x), [-30, -10, 10, 30]);
  assert.deepEqual(CURATED['3709b.dat'].map((c) => c.at.x), [-20, 0, 20]);
  assert.deepEqual(connectorsOf('3001.dat', ''), []);
  assert.equal(connectorsOf('3673.dat', '1 16 0 0 0 1 0 0 0 1 0 0 0 1 connhole.dat').length, 1); // the file wins
});

test('what fits: pins and axles in round holes, axles in axle holes, hinge top on hinge base', () => {
  const c = (kind, gender) => ({ kind, gender });
  assert.equal(fits(c('round', 'M'), c('round', 'F')), true);
  assert.equal(fits(c('round', 'F'), c('axle', 'M')), true);
  assert.equal(fits(c('axle', 'M'), c('axle', 'F')), true);
  assert.equal(fits(c('round', 'M'), c('axle', 'F')), false);
  assert.equal(fits(c('round', 'M'), c('round', 'M')), false);
  assert.equal(fits(c('hinge', 'M'), c('hinge', 'F')), true);
  assert.equal(fits(c('hinge', 'M'), c('round', 'F')), false);
  assert.equal(parallel({ x: 0, y: 0, z: 2 }, { x: 0, y: 0, z: -1 }), true);
  assert.equal(parallel({ x: 1, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }), false);
});

test('connectors turn and move with their part; distance to the pointer ray', () => {
  const pin = CURATED['3673.dat'];
  assert.deepEqual(placedConnectors(pin, { position: { x: 0, y: -14, z: -10 }, rotation: 1 }).map((c) => c.at), [{ x: 0, y: -14, z: 0 }, { x: 0, y: -14, z: -20 }]);
  assert.deepEqual(placeConnector(pin[0], 1).axis, { x: 0, y: 0, z: -1 });
  const ray = { origin: { x: 0, y: 0, z: 0 }, dir: { x: 0, y: 0, z: 2 } };
  assert.equal(rayDistance(ray, { x: 3, y: 4, z: 10 }), 5);
  assert.equal(rayDistance(ray, { x: 0, y: 0, z: -10 }), 10); // behind the viewer
});

test('a pin goes into the hole near the pointer, turned to line up, sticking out towards the viewer', () => {
  const brick = { id: 7, connectors: placedConnectors([hole({ x: 0, y: 10, z: 0 }, { x: 0, y: 0, z: -1 })], { position: { x: 0, y: -24, z: 0 }, rotation: 0 }) };
  const ray = { origin: { x: 0, y: -14, z: -500 }, dir: { x: 0, y: 0, z: 1 } };
  const found = connectionPlacement({ own: CURATED['3673.dat'], rotation: 0, targets: [brick], ray });
  assert.deepEqual(found, { position: { x: 0, y: -14, z: -10 }, rotation: 1, target: 7, connector: brick.connectors[0] });
  // the turn the user chose is kept when it fits
  assert.equal(connectionPlacement({ own: CURATED['3673.dat'], rotation: 3, targets: [brick], ray }).rotation, 3);
  // too far from the pointer, or nothing that fits: no connection
  assert.equal(connectionPlacement({ own: CURATED['3673.dat'], targets: [brick], ray: { origin: { x: 100, y: 0, z: -500 }, dir: { x: 0, y: 0, z: 1 } } }), null);
  assert.equal(connectionPlacement({ own: HINGES['3937.dat'], targets: [brick], ray }), null);
});

test('a hinge top goes onto a hinge base at its place; vertical holes take a pin in any turn', () => {
  const base = { id: 1, connectors: placedConnectors(HINGES['3937.dat'], { position: { x: 20, y: -24, z: 0 }, rotation: 1 }) };
  const ray = { origin: { x: 20, y: -500, z: 0 }, dir: { x: 0, y: 1, z: 0 } };
  assert.deepEqual(connectionPlacement({ own: HINGES['3938.dat'], rotation: 0, targets: [base], ray }).position, { x: 20, y: -24, z: 0 });
  const plate = { id: 2, connectors: placedConnectors(CURATED['3709b.dat'], { position: { x: 0, y: -8, z: 0 }, rotation: 0 }) };
  const axle = connectionPlacement({ own: [{ kind: 'axle', gender: 'M', at: { x: 0, y: 0, z: 0 }, axis: { x: 0, y: 1, z: 0 } }], rotation: 2, targets: [plate], ray: { origin: { x: 0, y: -500, z: 0 }, dir: { x: 0, y: 1, z: 0 } } });
  assert.deepEqual([axle.position, axle.rotation], [{ x: 0, y: -4, z: 0 }, 2]);
});
