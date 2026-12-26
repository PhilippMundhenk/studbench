// Snap and target feedback (#214): covered studs, the haptic pattern as the landing changes, the angle
// sign's arc and words, and a doorway as a target for a door.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BUZZ, DOUBLE_TICK, TICK, XRAY_MS, angleText, arcPath, coveredStuds, feel, landingKey } from '../../public/js/snap-feedback.js';
import { PIVOTS, connectionPlacement, connectorsOf, openingDistance, placedConnectors } from '../../public/js/connections.js';

const BRICK_2X2 = { w: 2, d: 2, h: 24, studs: [{ x: -10, z: -10 }, { x: 10, z: -10 }, { x: -10, z: 10 }, { x: 10, z: 10 }] };

test('the studs a part covers: every hole on the plate, only the holes over studs on a part', () => {
  assert.deepEqual(coveredStuds({ x: 0, y: -24, z: 0 }, BRICK_2X2, 0, { ground: true }), [{ x: -10, z: -10 }, { x: -10, z: 10 }, { x: 10, z: -10 }, { x: 10, z: 10 }]);
  // half over a 1 x 2 plate's two studs: two glow
  const below = { studs: [{ x: 10, z: -10 }, { x: 10, z: 10 }] };
  assert.deepEqual(coveredStuds({ x: 20, y: -32, z: 0 }, BRICK_2X2, 0, below), [{ x: 10, z: -10 }, { x: 10, z: 10 }]);
  assert.deepEqual(coveredStuds({ x: 100, y: -32, z: 0 }, BRICK_2X2, 0, below), []);
  assert.deepEqual(coveredStuds({ x: 0, y: -24, z: 0 }, { w: 1, d: 1, h: 24 }, 0, {}), []);
});

test('a finger feels a tick for a new place, a double tick when it connects, a buzz when it turns red', () => {
  const at = (x, valid = true, more = {}) => ({ position: { x, y: -24, z: 0 }, rotation: 0, valid, ...more });
  assert.equal(feel(null, null), null);
  assert.equal(feel(null, at(0)), TICK);
  assert.equal(feel(at(0), at(0)), null); // the same place: nothing
  assert.equal(feel(at(0), at(20)), TICK);
  assert.deepEqual(feel(at(20), at(40, true, { connected: 3 })), DOUBLE_TICK);
  assert.equal(feel(at(40), at(60, false)), BUZZ);
  assert.equal(feel(at(60, false), at(80, false)), null); // still red: no second buzz
  assert.equal(landingKey(null), '');
  assert.ok(XRAY_MS >= 500);
});

test('the angle sign: an arc from straight up round by the angle, and the angle in words', () => {
  assert.equal(arcPath(90), 'M20 20 L20 5 A15 15 0 0 1 35 20 Z');
  assert.equal(arcPath(-90), 'M20 20 L20 5 A15 15 0 0 0 5 20 Z');
  assert.match(arcPath(270), / 0 1 1 /); // the large arc
  assert.match(arcPath(400), /A15 15 0 1 1/); // never more than a full turn
  assert.equal(angleText(22.5), '22.5°');
  assert.equal(angleText(-0), '0°');
  assert.equal(angleText(45), '45°');
});

test('a ray through the middle of a doorway finds the frame; the hinge nearer to it wins (#214)', () => {
  const frame = { id: 1, position: { x: 0, y: -144, z: 10 }, rotation: 0 };
  const targets = [{ id: 1, connectors: placedConnectors(connectorsOf('60596.dat', '', new Map()), frame) }];
  assert.ok(PIVOTS['60596.dat'].every((c) => c.width === 64));
  const own = connectorsOf('60623.dat', '', new Map());
  // a ray straight down through the doorway, a little left of its middle (LDraw: +y is down)
  const ray = { origin: { x: -10, y: -400, z: 10 }, dir: { x: 0, y: 1, z: 0 } };
  const [left, right] = targets[0].connectors;
  assert.ok(openingDistance(ray, left) < openingDistance(ray, right));
  const hung = connectionPlacement({ own, targets, ray });
  assert.deepEqual(hung.position, { x: -32, y: -144, z: 15 });
  // to the right of the middle: the right hinge
  const other = connectionPlacement({ own, targets, ray: { ...ray, origin: { x: 12, y: -400, z: 10 } } });
  assert.equal(other.connector.at.x, 32);
  // a part without a width (no opening): the hinge line only
  assert.equal(openingDistance(ray, { ...left, width: undefined }), openingDistance(ray, { ...left, width: undefined, toward: undefined }));
});
