// Bars and clips (#167): clips from the clip primitives, bars from the table, a bar into a clip (on its
// side when the clip is level), a flag's clips anywhere on a pole and turned round it, the joints.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BARS, barJoints, barPlacement, clipOf, nearestOnBar, placedBarConnector } from '../../public/js/bars.js';
import { connectorsOf, fits, jointsOf, placedConnectors } from '../../public/js/connections.js';
import { checkStability } from '../../public/js/stability.js';

const I = '1 0 0 0 1 0 0 0 1';
// hand-written stand-ins for the lines that matter
const CLIP_PLATE = `0 Plate 1 x 1 with Clip Horizontal\n1 16 0 0 -20 ${I} clip3.dat`; // 6019
const FLAG = `0 Flag 2 x 2 Square\n1 16 0 4 0 ${I} clip1.dat\n1 16 0 36 0 ${I} clip1.dat`; // 2335
const down = (p, dx = 2) => ({ origin: { x: p.x + dx, y: p.y - 300, z: p.z }, dir: { x: 0, y: 1, z: 0 } });

test('a clip from its primitive: the horizontal clip of 6019 holds a bar along x, 2 LDU below the clip', () => {
  assert.deepEqual(connectorsOf('6019.dat', CLIP_PLATE, new Map()), [{ kind: 'clip', gender: 'F', at: { x: 0, y: 2, z: -20 }, axis: { x: 1, y: 0, z: 0 } }]);
  assert.deepEqual(connectorsOf('2335.dat', FLAG, new Map()).map((c) => [c.at.y, c.axis.y]), [[4, 1], [36, 1]]);
  assert.equal(clipOf('clip9.dat'), null);
});

test('the bar of 87994: along y from 0 to 60, held anywhere; handles of 2540 and 60478', () => {
  assert.deepEqual(connectorsOf('87994.dat', '', new Map()), [{ kind: 'bar', gender: 'M', at: { x: 0, y: 30, z: 0 }, axis: { x: 0, y: 1, z: 0 }, span: 30 }]);
  for (const list of Object.values(BARS)) for (const c of list) assert.equal(c.kind, 'bar');
  assert.equal(fits(BARS['87994.dat'][0], { kind: 'clip', gender: 'F' }), true);
  assert.equal(fits(BARS['87994.dat'][0], { kind: 'round', gender: 'F' }), false);
  assert.equal(fits({ kind: 'round', gender: 'M' }, { kind: 'clip', gender: 'F' }), false);
  // the point of the bar nearest to a ray, in steps of 2 LDU, never beyond its ends
  const pole = { at: { x: 0, y: 30, z: 0 }, axis: { x: 0, y: 1, z: 0 }, span: 30 };
  assert.deepEqual(nearestOnBar(pole, { origin: { x: 0, y: 13, z: -100 }, dir: { x: 0, y: 0, z: 1 } }), { x: 0, y: 14, z: 0 });
  assert.deepEqual(nearestOnBar(pole, { origin: { x: 0, y: 100, z: -100 }, dir: { x: 0, y: 0, z: 1 } }), { x: 0, y: 60, z: 0 });
  assert.deepEqual(nearestOnBar(pole, { origin: { x: 0, y: -100, z: 0 }, dir: { x: 0, y: 1, z: 0 } }), { x: 0, y: 30, z: 0 });
});

test('a 3L bar goes into a clip plate on its side, its middle in the clip; Turn turns it end for end; held', () => {
  const plate = { id: 1, connectors: placedConnectors(connectorsOf('6019.dat', CLIP_PLATE, new Map()), { position: { x: 0, y: -8, z: 10 }, rotation: 0 }) };
  const bar = connectorsOf('87994.dat', '', new Map());
  const into = barPlacement({ own: bar, targets: [plate], ray: down(plate.connectors[0].at) });
  assert.deepEqual([into.position, into.rotation, into.tilt, into.target], [{ x: -30, y: -6, z: -10 }, 1, 2, 1]);
  const rolled = barPlacement({ own: bar, targets: [plate], ray: down(plate.connectors[0].at), roll: 1 });
  assert.deepEqual([rolled.position, rolled.rotation, rolled.tilt], [{ x: 30, y: -6, z: -10 }, 3, 2]);
  assert.equal(barPlacement({ own: bar, targets: [plate], ray: down(plate.connectors[0].at, 40) }), null);
  assert.equal(barPlacement({ own: connectorsOf('3001.dat', '', new Map()), targets: [plate], ray: down(plate.connectors[0].at) }), null);
  // held: the bar is in the clip
  const placed = { id: 2, connectors: placedConnectors(bar, into) };
  assert.deepEqual(barJoints([plate, placed]), [{ a: 1, b: 2 }]);
  assert.deepEqual(jointsOf([plate, placed]), [{ a: 1, b: 2 }]);
  const sizes = { 'plate.dat': { w: 1, d: 1, h: 8 }, 'bar.dat': { w: 1, d: 1, h: 60 } };
  const parts = [{ id: 1, part: 'plate.dat', position: { x: 0, y: -8, z: 10 }, rotation: 0 }, { id: 2, part: 'bar.dat', ...into }];
  assert.deepEqual(checkStability(parts, (p) => sizes[p], barJoints([plate, placed])).floating, []);
  // not held: the clip beside the bar's end, or across it
  assert.deepEqual(barJoints([plate, { id: 3, connectors: placedConnectors(bar, { position: { x: -70, y: -6, z: -10 }, rotation: 1, tilt: 2 }) }]), []);
  assert.deepEqual(barJoints([plate, { id: 3, connectors: placedConnectors(bar, { position: { x: 0, y: -36, z: -20 }, rotation: 0 }) }]), []);
});

test('a flag on a pole: its clip at the height the pointer is at, turned round the pole by Turn', () => {
  const pole = { id: 1, connectors: placedConnectors(BARS['87994.dat'], { position: { x: 100, y: -60, z: 0 }, rotation: 0 }) };
  const flag = connectorsOf('2335.dat', FLAG, new Map());
  const side = { origin: { x: 100, y: -40, z: -300 }, dir: { x: 0, y: 0, z: 1 } };
  const on = barPlacement({ own: flag, targets: [pole], ray: side });
  assert.deepEqual([on.position, on.rotation, on.swing, on.tilt], [{ x: 100, y: -44, z: 0 }, 0, 0, 0]);
  const turned = barPlacement({ own: flag, targets: [pole], ray: side, angle: 22.5 });
  assert.deepEqual([turned.position, turned.rotation, turned.swing], [{ x: 100, y: -44, z: 0 }, 0, 22.5]);
  assert.deepEqual(placedBarConnector(flag[0], { position: on.position, rotation: 1 }).axis, { x: 0, y: 1, z: 0 });
});
