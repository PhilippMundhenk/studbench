// Technic completion (#168): male pins and axles read from their primitives (a pin's 20 LDU along -Y of
// `connect*`/`confric*`, an axle between its two end faces), axles with a stop and a towball axle from
// the table, beams' holes, gears from their teeth and which gears mesh.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CURATED, connectionPlacement, connectorsOf, fits, gearOf, jointsOf, meshes, pitchRadius, placedConnectors } from '../../public/js/connections.js';

const I = '1 0 0 0 1 0 0 0 1';
const ALONG_X = '0 1 0 -1 0 0 0 0 1'; // the primitive's Y axis along +x
const BACK_X = '0 -1 0 1 0 0 0 0 1'; // along -x
// hand-written stand-ins for the lines that matter, from the same primitives as the library's files
const PIN_LONG = `0 Technic Pin Long with Friction\n1 16 -10 0 0 ${ALONG_X} confric5.dat\n1 16 10 0 0 ${BACK_X} confric6.dat\n1 16 -10 0 0 ${BACK_X} confric8.dat`; // 6558
const AXLE_2 = `0 Technic Axle 2\n1 16 20 0 0 ${BACK_X} axleend2.dat\n1 16 -20 0 0 ${ALONG_X} axleend2.dat`; // 3704
const AXLE_PIN = `0 Technic Axle Pin\n1 16 0 0 0 ${ALONG_X} confric4.dat\n1 16 0 0 0 ${BACK_X} axleend20.dat\n1 16 20 0 0 ${BACK_X} axleend2.dat`; // 43093
const BEAM_3 = `0 Technic Beam 3\n1 16 0 0 0 ${I} beamhole.dat\n1 16 0 0 -20 ${I} beamhole.dat\n1 16 0 0 20 ${I} beamhole.dat`; // 32523
const GEAR_8 = `0 Technic Gear 8\n1 16 0 0 -10 1 0 0 0 0 -1 0 20 0 axlehole.dat\n${Array.from({ length: 8 }, (_, a) => `1 16 ${(7 * Math.cos((a * Math.PI) / 4)).toFixed(3)} ${(7 * Math.sin((a * Math.PI) / 4)).toFixed(3)} 0 ${I} tooth8.dat`).join('\n')}`; // 3647
const pts = (list) => list.map((c) => `${c.kind}${c.gender} ${c.at.x} ${c.at.y} ${c.at.z}`);

test('male pins from their primitives: 20 LDU from the collar along -Y; a long pin is three of them', () => {
  assert.deepEqual(pts(connectorsOf('6558.dat', PIN_LONG, new Map())), ['roundM -20 0 0', 'roundM 20 0 0', 'roundM 0 0 0']);
  // the pin read from its file is the curated one (3673), the other way round
  const pin = connectorsOf('3673.dat', `1 16 0 0 0 ${ALONG_X} connect.dat\n1 16 0 0 0 ${BACK_X} connect.dat`, new Map());
  assert.deepEqual(pts(pin).sort(), pts(CURATED['3673.dat']).sort());
});

test('male axles: between two end faces that face each other; 20 LDU of axleend20; the table for one end', () => {
  assert.deepEqual(pts(connectorsOf('3704.dat', AXLE_2, new Map())), ['axleM 10 0 0', 'axleM -10 0 0']);
  assert.deepEqual(pts(connectorsOf('43093.dat', AXLE_PIN, new Map())), ['roundM -10 0 0', 'axleM 10 0 0']);
  // two end faces that face away from each other, or are not on one line, are no axle
  assert.deepEqual(connectorsOf('x.dat', `1 16 20 0 0 ${ALONG_X} axleend2.dat\n1 16 -20 0 0 ${BACK_X} axleend2.dat`, new Map()), []);
  assert.deepEqual(connectorsOf('x.dat', `1 16 20 0 0 ${BACK_X} axleend2.dat\n1 16 -20 0 20 ${ALONG_X} axleend2.dat`, new Map()), []);
  // an axle with a stop (87083) and a towball axle (2736) have one end face: from the table
  assert.deepEqual(pts(connectorsOf('87083.dat', `1 16 -40 0 0 ${ALONG_X} axleend2.dat`, new Map())), ['axleM -30 0 0', 'axleM -10 0 0', 'axleM 10 0 0', 'axleM 30 0 0']);
  assert.deepEqual(pts(connectorsOf('2736.dat', '', new Map()).filter((c) => c.kind === 'axle')), ['axleM 7.5 0 0']); // and its tow ball (#169)
});

test('a beam 3 has three holes; a gear 8 an axle hole and 8 teeth about z', () => {
  assert.deepEqual(pts(connectorsOf('32523.dat', BEAM_3, new Map())), ['roundF 0 0 0', 'roundF 0 0 -20', 'roundF 0 0 20']);
  const gear = connectorsOf('3647.dat', GEAR_8, new Map());
  assert.deepEqual(pts(gear), ['axleF 0 0 0', 'gearN 0 0 0']);
  assert.equal(gear[1].teeth, 8);
  assert.deepEqual(gear[1].axis, { x: 0, y: 0, z: 1 });
  assert.equal(gearOf([{ at: { x: 0, y: 0, z: 0 }, count: 8 }]), null);
  assert.equal(gearOf([{ at: { x: 1, y: 0, z: 0 }, count: 3 }, { at: { x: 2, y: 0, z: 0 }, count: 3 }, { at: { x: 3, y: 0, z: 0 }, count: 3 }]), null); // in a line
  assert.equal(fits(gear[1], gear[1]), false);
  assert.equal(fits(gear[1], { kind: 'axle', gender: 'M' }), false);
});

test('an axle through a beam and a gear: both hold it; gears mesh by their pitch radii', () => {
  const beam = { id: 1, connectors: placedConnectors(connectorsOf('32523.dat', BEAM_3, new Map()), { position: { x: 0, y: -8, z: 0 }, rotation: 0 }) };
  const axle = connectorsOf('3704.dat', AXLE_2, new Map());
  // an axle into the beam's middle hole (vertical): only an upright axle could; the axle lies along x
  assert.equal(connectionPlacement({ own: axle, targets: [beam], ray: { origin: { x: 0, y: -300, z: 0 }, dir: { x: 0, y: 1, z: 0 } } }), null);
  // a Technic brick's hole along z takes it turned a quarter, the gear goes on its other end
  const brick = { id: 1, connectors: placedConnectors(CURATED['3709b.dat'].map((c) => ({ ...c, axis: { x: 0, y: 0, z: 1 }, at: { ...c.at, y: 10 } })).slice(1, 2), { position: { x: 0, y: -24, z: 0 }, rotation: 0 }) };
  const into = connectionPlacement({ own: axle, targets: [brick], ray: { origin: { x: 0, y: -14, z: -300 }, dir: { x: 0, y: 0, z: 1 } } });
  assert.equal(into.rotation % 2, 1);
  const placedAxle = { id: 2, connectors: placedConnectors(axle, into) };
  const free = placedAxle.connectors.find((c) => Math.abs(c.at.z) > 1);
  const gear = connectorsOf('3647.dat', GEAR_8, new Map());
  const on = connectionPlacement({ own: gear, targets: [placedAxle], ray: { origin: { x: 0, y: -300, z: free.at.z }, dir: { x: 0, y: 1, z: 0 } } });
  assert.deepEqual(on.position, free.at);
  const placedGear = { id: 3, connectors: placedConnectors(gear, on) };
  assert.deepEqual(jointsOf([brick, placedAxle, placedGear]).sort((x, y) => x.a - y.a || x.b - y.b), [{ a: 1, b: 2 }, { a: 2, b: 3 }]);
  // gears: 8 and 24 teeth mesh 40 LDU apart (10 + 30), two 24s 60 apart; not in one plane or across: no mesh
  assert.deepEqual([pitchRadius(8), pitchRadius(24), pitchRadius(40)], [10, 30, 50]);
  const g = (id, x, z = 0, teeth = 24) => ({ id, connectors: [{ kind: 'gear', gender: 'N', at: { x, y: 0, z }, axis: { x: 0, y: 0, z: 1 }, teeth }] });
  assert.deepEqual(meshes([g(1, 0, 0, 8), g(2, 40), g(3, 100), g(4, 160, 8), g(5, 300)]), [{ a: 1, b: 2 }, { a: 2, b: 3 }]);
  assert.deepEqual(meshes([g(1, 0, 0, 8), { id: 2, connectors: [{ kind: 'gear', gender: 'N', at: { x: 40, y: 0, z: 0 }, axis: { x: 1, y: 0, z: 0 }, teeth: 24 }] }]), []);
});
