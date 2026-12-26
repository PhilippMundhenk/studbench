import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MIN_STUD_PX, closeEnough, frameBox, isEmptyBox } from '../../public/js/framing.js';

const box = (min, max) => ({ min: { x: min[0], y: min[1], z: min[2] }, max: { x: max[0], y: max[1], z: max[2] } });
const opts = { fov: 45, aspect: 1, direction: { x: 500, y: 450, z: 700 } };
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

test('an empty box or no box frames nothing (the home view stays)', () => {
  assert.equal(frameBox(null, opts), null);
  assert.equal(frameBox(box([Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]), opts), null);
  assert.equal(isEmptyBox(box([1, 0, 0], [0, 1, 1])), true);
  assert.equal(isEmptyBox(box([0, 0, 0], [0, 0, 0])), false);
});

test('the camera looks at the centre from the home direction, at a distance that fits the box', () => {
  const b = box([-40, 0, -20], [40, 28, 20]);
  const { target, position } = frameBox(b, opts);
  assert.deepEqual(target, { x: 0, y: 14, z: 0 });
  const radius = Math.hypot(40, 14, 20);
  const d = dist(position, target);
  assert.ok(Math.abs(d - (radius * 1.2) / Math.sin((22.5 * Math.PI) / 180)) < 1e-9);
  // same direction as home
  const dir = { x: (position.x - target.x) / d, y: (position.y - target.y) / d, z: (position.z - target.z) / d };
  const h = Math.hypot(500, 450, 700);
  assert.ok(Math.abs(dir.x - 500 / h) < 1e-9 && Math.abs(dir.z - 700 / h) < 1e-9);
});

test('a narrow view (phone) moves further away; limits and the ground are kept', () => {
  const b = box([-100, 0, -100], [100, 24, 100]);
  const wide = dist(frameBox(b, opts).position, frameBox(b, opts).target);
  const narrow = frameBox(b, { ...opts, aspect: 0.5 });
  assert.ok(dist(narrow.position, narrow.target) > wide);
  const near = frameBox(box([0, 0, 0], [1, 1, 1]), { ...opts, minDistance: 40 });
  assert.ok(Math.abs(dist(near.position, near.target) - 40) < 1e-9);
  const far = frameBox(box([-5000, 0, -5000], [5000, 10, 5000]), { ...opts, maxDistance: 4000 });
  assert.ok(Math.abs(dist(far.position, far.target) - 4000) < 1e-6);
  assert.equal(frameBox(box([0, -30, 0], [10, -10, 10]), opts).target.y, 0);
  assert.ok(frameBox(box([0, 0, 0], [1, 1, 1]), { ...opts, direction: { x: 0, y: 0, z: 0 } }));
});

test('on a touch screen framing comes close enough for a stud of 32 px (#136)', () => {
  assert.equal(MIN_STUD_PX, 32);
  const d = closeEnough({ height: 400, fov: 45 });
  // a stud (20 LDU) at that distance is exactly 32 px on a 400 px tall view
  const px = (20 * 400) / (2 * d * Math.tan((22.5 * Math.PI) / 180));
  assert.ok(Math.abs(px - 32) < 1e-9);
  assert.ok(closeEnough({ height: 800, fov: 45 }) > d); // a taller view may stay further away
  assert.ok(Math.abs(closeEnough({ height: 400, fov: 45, size: 40, px: 64 }) - d) < 1e-9);
});

test('the view follows the build (#219): only when a part is near the edge; out as far as needed and allowed', async () => {
  const { outOfView, followView, FOLLOW_EDGE } = await import('../../public/js/framing.js');
  assert.equal(outOfView([{ x: 0, y: 0, z: 0.5 }, { x: 0.5, y: -0.6, z: 0.5 }]), false);
  assert.equal(outOfView([{ x: FOLLOW_EDGE + 0.05, y: 0, z: 0.5 }]), true);
  assert.equal(outOfView([{ x: 0, y: 0, z: 1.2 }]), true); // behind the camera
  const fit = { target: { x: 10, y: 0, z: 0 }, position: { x: 10, y: 300, z: 400 } }; // 500 away
  const focus = { x: 100, y: 0, z: 0 };
  assert.deepEqual(followView({ fit, focus, distance: 300, max: 1000 }), { target: fit.target, distance: 500 });
  assert.deepEqual(followView({ fit, focus, distance: 700, max: 1000 }), { target: fit.target, distance: 700 }); // never closer
  assert.deepEqual(followView({ fit, focus, distance: 300, max: 400 }), { target: focus, distance: 400 }); // too big: the part
  assert.deepEqual(followView({ fit: null, focus, distance: 300, max: 400 }), { target: focus, distance: 300 });
  assert.deepEqual(followView({ fit, focus, distance: 700, max: 400 }), { target: fit.target, distance: 700 }); // zoomed out by hand: not closer
});

test('the view follows with room ahead (#241): above a part on a part, and further along a row', async () => {
  const { ROOM_UP, roomAhead } = await import('../../public/js/framing.js');
  const part = box([-20, -96, -20], [20, -72, 20]); // a 2 x 2 brick on a tower (LDraw: -Y up)
  assert.deepEqual(roomAhead(part), box([-20, -96 - ROOM_UP, -20], [20, -72, 20]));
  const ground = box([40, -24, -20], [120, 0, 20]); // on the plate: no room above it, framed as before
  assert.deepEqual(roomAhead(ground), ground);
  // a row to the right (+X), two steps the same way: the next brick's place is in it too
  const row = [box([-120, -24, -20], [-40, 0, 20]), box([-40, -24, -20], [40, 0, 20])];
  assert.deepEqual(roomAhead(ground, row[1], row[0]), box([40, -24, -20], [200, 0, 20]));
  // towards the camera (-Z) twice
  assert.deepEqual(roomAhead(box([0, -24, -60], [40, 0, -20]), box([0, -24, -20], [40, 0, 20]), box([0, -24, 20], [40, 0, 60])), box([0, -24, -100], [40, 0, -20]));
  // one step only, or a turn: no room sideways
  assert.deepEqual(roomAhead(ground, row[1]), ground);
  assert.deepEqual(roomAhead(ground, row[1], box([-40, -24, -100], [40, 0, -60])), ground);
  // right on top of the last one: no way to go sideways
  assert.deepEqual(roomAhead(part, box([-20, -72, -20], [20, -48, 20]), box([-20, -48, -20], [20, -24, 20]), 0), part);
});
