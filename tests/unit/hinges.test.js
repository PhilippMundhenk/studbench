// Hinges and turntables (#165): the joints, click hinges from their primitives, placing with an angle,
// stepping a placed part, joints in the stability check, and the bend in the model and in LDraw files.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HINGES, clickHinge, clickJoint, nextAngle } from '../../public/js/hinges.js';
import { connectionPlacement, connectorsFromLdraw, connectorsOf, fits, hinged, isJoint, jointPlacement, jointsOf, nextJointStep, placedConnectors } from '../../public/js/connections.js';
import { ANGLE_STEP, Model, rotationMatrix, turnOf } from '../../public/js/model.js';
import { parseLdraw, writeLdr } from '../../public/js/ldraw-io.js';
import { orientedSize } from '../../public/js/snap.js';
import { checkStability } from '../../public/js/stability.js';

const I = '1 0 0 0 1 0 0 0 1';
const down = (at, dx = 3) => ({ origin: { x: at.x + dx, y: at.y - 300, z: at.z }, dir: { x: 0, y: 1, z: 0 } });
const at = (p, id, part) => ({ id, connectors: placedConnectors(connectorsOf(part, '', new Map()), p) });

test('the table: turntables and swivel plates turn about Y, hinge tops bend about X, finger plates about Z', () => {
  for (const [part, list] of Object.entries(HINGES)) {
    for (const c of list) {
      assert.ok(isJoint(c), part);
      assert.ok(c.step > 0 && c.step % ANGLE_STEP === 0, part);
      if (c.kind === 'swivel') assert.deepEqual(c.axis, { x: 0, y: 1, z: 0 }, part);
    }
    assert.equal(hinged(part), true, `${part} is measured exactly`);
  }
  assert.equal(fits(HINGES['3404.dat'][0], HINGES['3403.dat'][0]), true);
  assert.equal(fits(HINGES['3679.dat'][0], HINGES['3403.dat'][0]), false); // another family
  assert.equal(fits(HINGES['6134.dat'][0], HINGES['3937.dat'][0]), true);
  assert.equal(fits(HINGES['3938.dat'][0], HINGES['3404.dat'][0]), false);
  assert.equal(fits(HINGES['3938.dat'][0], { kind: 'round', gender: 'F' }), false);
  assert.equal(isJoint({ kind: 'round' }), false);
  assert.equal(isJoint(undefined), false);
});

test('click hinges from their primitives: single fingers male, dual female, only standing upright', () => {
  assert.equal(clickHinge('clh6.dat'), 'M');
  assert.equal(clickHinge('clh4.dat'), 'F');
  assert.equal(clickHinge('clh9.dat'), null);
  assert.equal(clickHinge('clh6c.dat'), null);
  assert.equal(clickHinge('stud.dat'), null);
  assert.equal(clickJoint('M', { x: 20, y: 2, z: 0 }, { x: 0, y: 1, z: 0 }).toward.x, -1);
  assert.equal(clickJoint('M', { x: 0, y: 2, z: 0 }, { x: 0, y: -1, z: 0 }).toward, undefined);
  assert.equal(clickJoint('M', { x: 20, y: 2, z: 0 }, { x: 1, y: 0, z: 0 }), null);
  // 44301a's single finger at (20, 2, 0) and 44302a's dual finger at (26, 2, 0), both standing up
  const single = connectorsFromLdraw(`1 16 20 2 0 ${I} clh6.dat`);
  const dual = connectorsFromLdraw(`1 16 26 2 0 ${I} clh4.dat\n1 16 26 2 6.2 ${I} clh-base.dat`);
  assert.deepEqual([single.length, dual.length], [1, 1]);
  assert.equal(fits(single[0], dual[0]), true);
  // they go on facing each other: the single finger's plate turned round, its finger on the dual one's
  const base = { id: 1, connectors: placedConnectors(dual, { position: { x: 0, y: -8, z: 0 }, rotation: 0 }) };
  const found = connectionPlacement({ own: single, targets: [base], ray: down({ x: 26, y: -6, z: 0 }) });
  assert.deepEqual([found.position, found.rotation, found.swing], [{ x: 46, y: -8, z: 0 }, 2, 0]);
  // a click hinge steps by 22.5 degrees about its axis, which stays where it is
  const step = jointPlacement(single[0], base.connectors[0], 2, 22.5);
  assert.deepEqual([step.rotation, step.swing], [2, 22.5]);
  assert.equal(nextAngle('swivel', 350, 22.5), 12.5);
  assert.equal(nextAngle('hinge', 90, 22.5), -90);
  assert.equal(nextAngle('hinge', -22.5, 22.5), 0);
});

test('a hinge top bends 45 degrees on its base, about the axis at y = 10; it stays joined and held', () => {
  const base = { id: 1, part: '3937.dat', position: { x: 0, y: -24, z: 0 }, rotation: 0 };
  const placedBase = at(base, 1, '3937.dat');
  const own = connectorsOf('3938.dat', '', new Map());
  const flat = connectionPlacement({ own, targets: [placedBase], ray: down({ x: 0, y: -14, z: 0 }) });
  assert.deepEqual([flat.position, flat.rotation, flat.bend], [{ x: 0, y: -24, z: 0 }, 0, undefined]);
  const up = connectionPlacement({ own, angle: 45, targets: [placedBase], ray: down({ x: 0, y: -14, z: 0 }) });
  assert.deepEqual([up.position, up.rotation, up.bend], [{ x: 0, y: -21.071, z: -7.071 }, 0, 45]);
  const top = { id: 2, part: '3938.dat', position: up.position, rotation: 0, bend: 45 };
  const joints = jointsOf([placedBase, at(top, 2, '3938.dat')]);
  assert.deepEqual(joints, [{ a: 1, b: 2 }]);
  // the stability check: the base stands on the plate, the bent top is held by the hinge
  const sizes = { '3937.dat': { w: 2, d: 1, h: 24 }, '3938.dat': { w: 2, d: 1, h: 16 } };
  assert.deepEqual(checkStability([base, top], (p) => sizes[p], joints).floating, []);
  // Turn steps it on: 67.5 degrees
  const next = nextJointStep({ own, p: top, targets: [placedBase] });
  assert.deepEqual([next.bend, next.bendAxis, next.target, next.rotation], [67.5, 'x', 1, 0]);
  // a bent part's box is its turned box, with no studs on top
  assert.deepEqual(orientedSize({ w: 2, d: 1, h: 8 }, 0, 90).studs, []);
  assert.equal(nextJointStep({ own, p: { ...top, position: { x: 100, y: 0, z: 0 } }, targets: [placedBase] }), null);
  assert.equal(nextJointStep({ own: connectorsOf('3001.dat', '', new Map()), p: top, targets: [placedBase] }), null);
});

test('finger hinge plates go on end to end and bend about Z; a turntable top turns 15 degrees on its base', () => {
  const plate = at({ position: { x: 0, y: -8, z: 0 }, rotation: 0 }, 1, '4275b.dat');
  const own = connectorsOf('4276b.dat', '', new Map());
  const found = connectionPlacement({ own, targets: [plate], ray: down({ x: 30, y: -4, z: 0 }) });
  assert.deepEqual([found.position, found.rotation], [{ x: 60, y: -8, z: 0 }, 2]);
  const bent = connectionPlacement({ own, angle: 22.5, targets: [plate], ray: down({ x: 30, y: -4, z: 0 }) });
  assert.deepEqual([bent.bend, bent.bendAxis], [22.5, 'z']);
  // the turntable
  const base = at({ position: { x: 100, y: -8, z: 0 }, rotation: 0 }, 1, '3680.dat');
  const top = connectionPlacement({ own: connectorsOf('3679.dat', '', new Map()), rotation: 1, targets: [base], ray: down({ x: 100, y: -8, z: 0 }) });
  assert.deepEqual([top.position, top.rotation, top.swing], [{ x: 100, y: -8, z: 0 }, 1, 0]);
  const turned = nextJointStep({ own: connectorsOf('3679.dat', '', new Map()), p: { id: 2, position: top.position, rotation: 1 }, targets: [base] });
  assert.deepEqual([turned.position, turned.rotation, turned.swing, turned.angle], [{ x: 100, y: -8, z: 0 }, 1, 15, 105]);
});

test('the model keeps angles in steps of 7.5 degrees; LDraw files keep the bend and the swing', () => {
  const model = new Model();
  const p = model.add({ part: '3938.dat', colour: 4, position: { x: 0, y: -21.071, z: -7.071 }, bend: 45 });
  assert.equal(p.bend, 45);
  assert.equal('bendAxis' in p, false);
  assert.equal(model.add({ part: '4276b.dat', colour: 4, position: { x: 0, y: 0, z: 0 }, bend: -22.5, bendAxis: 'z' }).bendAxis, 'z');
  assert.equal(model.add({ part: '3679.dat', colour: 4, position: { x: 0, y: 0, z: 0 }, swing: 15 }).swing, 15);
  for (const bad of [{ bend: 10 }, { bend: -180 }, { bend: 187.5 }, { swing: 90 }, { swing: 31 }, { bend: 45, bendAxis: 'y' }]) {
    assert.throws(() => model.add({ part: '3001.dat', colour: 4, position: { x: 0, y: 0, z: 0 }, ...bad }), /swing|bend/, JSON.stringify(bad));
  }
  assert.deepEqual(turnOf(rotationMatrix(1, 15, 0, 45)), { rotation: 1, swing: 15, bend: 45 });
  assert.deepEqual(turnOf(rotationMatrix(0, 0, 0, 30, 'z')), { rotation: 0, swing: 0, bend: 30, bendAxis: 'z' });
  assert.deepEqual(turnOf(22.5), { rotation: 0, swing: 22.5 });
  const back = parseLdraw(writeLdr(model.parts, { name: 'Hinges', today: '2026-12-25' }));
  assert.deepEqual(back.skipped, []);
  assert.deepEqual(back.parts.map(({ part, position, rotation, swing, bend, bendAxis }) => ({ part, position, rotation, swing, bend, bendAxis })), [
    { part: '3938.dat', position: { x: 0, y: -21.071, z: -7.071 }, rotation: 0, swing: undefined, bend: 45, bendAxis: undefined },
    { part: '4276b.dat', position: { x: 0, y: 0, z: 0 }, rotation: 0, swing: undefined, bend: -22.5, bendAxis: 'z' },
    { part: '3679.dat', position: { x: 0, y: 0, z: 0 }, rotation: 0, swing: 15, bend: undefined, bendAxis: undefined },
  ]);
});
