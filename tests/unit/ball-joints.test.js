// Ball joints and tow balls (#169): Joint-8 balls and sockets from their primitives, tow balls and their
// sockets from the table; a ball fits only its kind of socket; a trailer hitched to a car faces away from
// it and turns about the ball in steps of 22.5 degrees; the hitch holds.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HINGES, ballJoint } from '../../public/js/hinges.js';
import { connectionPlacement, connectorsOf, fits, jointsOf, nextJointStep, placedConnectors } from '../../public/js/connections.js';
import { checkStability } from '../../public/js/stability.js';

const I = '1 0 0 0 1 0 0 0 1';
const BALL_PLATE = `0 Plate 1 x 2 with Ball Joint-8 on Side\n1 16 0 4 -20 ${I} joint8ball.dat`; // 14417
const SOCKET_PLATE = `0 Plate 1 x 2 with Socket Joint-8\n1 16 30 4 0 ${I} joint8socket1.dat\n1 16 30 4 0 ${I} joint8socket3.dat`; // 14418
const down = (p) => ({ origin: { x: p.x + 2, y: p.y - 300, z: p.z }, dir: { x: 0, y: 1, z: 0 } });

test('a ball fits its socket: Joint-8 from the primitives, tow balls from the table, never each other', () => {
  const ball = connectorsOf('14417.dat', BALL_PLATE, new Map());
  const socket = connectorsOf('14418.dat', SOCKET_PLATE, new Map());
  assert.deepEqual(ball.map((c) => [c.gender, c.family, c.at]), [['M', 'joint8', { x: 0, y: 4, z: -20 }]]);
  assert.deepEqual(socket.map((c) => [c.gender, c.family, c.at]), [['F', 'joint8', { x: 30, y: 4, z: 0 }]]); // two socket primitives, one socket
  assert.equal(fits(ball[0], socket[0]), true);
  assert.equal(fits(ball[0], HINGES['3183a.dat'][0]), false); // a tow ball socket
  assert.equal(fits(HINGES['3184.dat'][0], HINGES['3183a.dat'][0]), true);
  assert.equal(fits(HINGES['6628.dat'][0], HINGES['3183c.dat'][0]), true);
  assert.equal(ballJoint('M', { x: 0, y: 0, z: 0 }).toward, undefined); // on the origin: no direction
  assert.deepEqual(connectorsOf('6628.dat', '', new Map()).map((c) => c.kind), ['swivel']);
  // a ball on a socket arm: the two parts face each other
  const arm = { id: 1, connectors: placedConnectors(socket, { position: { x: 0, y: -8, z: 0 }, rotation: 0 }) };
  const on = connectionPlacement({ own: ball, targets: [arm], ray: down({ x: 30, y: -4, z: 0 }) });
  assert.deepEqual([on.position, on.rotation], [{ x: 50, y: -8, z: 0 }, 1]);
});

test('a trailer hitched to a car: facing away, turning about the ball, held', () => {
  const carPart = { id: 1, part: '3184.dat', position: { x: 0, y: -8, z: 10 }, rotation: 0 };
  const car = { id: 1, connectors: placedConnectors(connectorsOf('3184.dat', '', new Map()), carPart) };
  assert.deepEqual(car.connectors[0].at, { x: 0, y: -4, z: -18 });
  const trailer = connectorsOf('3183a.dat', '', new Map());
  const hitch = connectionPlacement({ own: trailer, targets: [car], ray: down(car.connectors[0].at) });
  assert.deepEqual([hitch.position, hitch.rotation, hitch.swing], [{ x: 0, y: -8, z: -40.5 }, 2, 0]);
  // Turn: 22.5 degrees about the ball, which stays where it is
  const turned = nextJointStep({ own: trailer, p: { id: 2, position: hitch.position, rotation: 2 }, targets: [car] });
  assert.deepEqual([turned.position, turned.rotation, turned.swing, turned.target], [{ x: -8.61, y: -8, z: -38.787 }, 2, 22.5, 1]);
  const trailerPart = { id: 2, part: '3183a.dat', position: turned.position, rotation: 2, swing: 22.5 };
  const joints = jointsOf([car, { id: 2, connectors: placedConnectors(trailer, trailerPart) }]);
  assert.deepEqual(joints, [{ a: 1, b: 2 }]);
  // the trailer has no wheels here: only the hitch holds it up
  const sizes = { '3184.dat': { w: 4, d: 1, h: 8 }, '3183a.dat': { w: 4, d: 1, h: 8 } };
  const lifted = { ...trailerPart, position: { ...trailerPart.position, y: -20 } };
  assert.deepEqual(checkStability([carPart, lifted], (p) => sizes[p], joints).floating, []);
  assert.deepEqual(checkStability([carPart, lifted], (p) => sizes[p]).floating, [2]);
});
