// Doors, window panes, shutters, sashes and glass in their frames (#153): the door's pins meet the
// frame's holes for every family, Turn swings the door 0, 45 and 90 degrees, export keeps it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PIVOTS, connectionPlacement, connectorsOf, fits, hinged, needsFrame, nextSwing, pivotPlacement, placeConnector,
  placedConnectors, segmentDistance,
} from '../../public/js/connections.js';
import { Model, rotationMatrix, turnOf } from '../../public/js/model.js';
import { parseLdraw, partLines, writeLdr } from '../../public/js/ldraw-io.js';
import { partBox, sizeFromBox } from '../../public/js/snap.js';

// frame -> the parts that hang in it, per family of the issue
const FAMILIES = {
  'door frame 1 x 4 x 6': ['60596.dat', ['60616a.dat', '60616b.dat', '60621.dat', '60623.dat', '5032.dat', '79730.dat', '92589.dat', '60797c01.dat', '60797c04.dat']],
  'door frame 1 x 4 x 6 type 1': ['30179.dat', ['30178c01.dat', '30178c05.dat']],
  'window 1 x 2 x 3 with panes and glass': ['60593.dat', ['60607.dat', '60608.dat', '60602.dat']],
  'window 1 x 2 x 2 with glass': ['60592.dat', ['60601.dat', '86209.dat']],
  'window 1 x 4 x 3 with panes and a sash': ['60594.dat', ['60607.dat', '60608.dat', '60603.dat', '86210.dat']],
  'window 1 x 4 x 3 with panes, shutters and glass': ['3853.dat', ['3854.dat', '3856.dat', '3855a.dat', '3855b.dat']],
  'garage door frame with garage doors': ['821c.dat', ['822ac01.dat', '822bc01.dat', '822bc02.dat', '822cc01.dat', '822dc01.dat', '822dc01p01.dat']],
};
const FRAME_AT = { position: { x: 20, y: -144, z: -40 }, rotation: 1 };
const close = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 0.01;
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;

for (const [family, [frame, parts]] of Object.entries(FAMILIES)) {
  test(`${family}: every part's pins meet the frame's holes, facing into the frame`, () => {
    const holes = placedConnectors(PIVOTS[frame], FRAME_AT);
    for (const part of parts) {
      const own = PIVOTS[part];
      assert.ok(needsFrame(own), `${part} needs a frame`);
      const fitting = holes.filter((t) => own.some((c) => fits(c, t)));
      assert.ok(fitting.length, `${part} fits ${frame}`);
      for (const t of fitting) {
        const c = own.find((o) => fits(o, t));
        const hung = [0, 1, 2, 3].map((k) => pivotPlacement(c, t, k)).filter(Boolean);
        assert.equal(hung.length, 1, `${part}: one turn faces into the frame`);
        const pin = placeConnector(c, hung[0].rotation, hung[0].position, hung[0].swing);
        assert.ok(close(pin.at, t.at), `${part}: pin on hole`);
        assert.ok(dot(pin.toward, t.toward) > 0.99, `${part}: body into the opening`);
      }
    }
  });
}

test('Turn swings a door about its hinge: closed, 45 and 90 degrees towards the open side, then closed', () => {
  for (const [frame, door] of [['60596.dat', '60623.dat'], ['30179.dat', '30178c01.dat'], ['60593.dat', '60608.dat'], ['3853.dat', '3856.dat'], ['3853.dat', '3854.dat']]) {
    const c = PIVOTS[door][0];
    for (const t of placedConnectors(PIVOTS[frame], FRAME_AT).filter((h) => fits(c, h))) {
      const k = [0, 1, 2, 3].find((turn) => pivotPlacement(c, t, turn));
      const angles = [];
      for (const step of [0, 1, 2]) {
        const p = pivotPlacement(c, t, k, step);
        const pin = placeConnector(c, p.rotation, p.position, p.swing);
        assert.ok(close(pin.at, t.at), `${door} step ${step}: the hinge stays in the holes`);
        angles.push(Math.round((Math.acos(Math.max(-1, Math.min(1, dot(pin.toward, t.toward)))) * 180) / Math.PI));
        if (step) assert.ok(dot(pin.toward, t.open) > 0.7, `${door} opens to the frame's open side`);
      }
      assert.deepEqual(angles, [0, 45, 90]);
      // nextSwing walks the same steps on a placed door and back to closed
      let p = { ...pivotPlacement(c, t, k) };
      const seen = [];
      for (let i = 0; i < 3; i += 1) {
        const next = nextSwing({ own: PIVOTS[door], p, targets: [{ id: 9, connectors: [t] }] });
        assert.equal(next.target, 9);
        seen.push(next.step);
        p = next;
      }
      assert.deepEqual(seen, [1, 2, 0]);
      assert.deepEqual([p.rotation, p.swing], [k, 0]);
    }
  }
  // glass, sashes and garage doors stay closed; a door that hangs in no frame does not swing
  const glass = PIVOTS['60602.dat'][0];
  const pane = placedConnectors(PIVOTS['60593.dat'], FRAME_AT).find((t) => fits(glass, t));
  assert.equal(pivotPlacement(glass, pane, 1, 2).swing, 0);
  assert.equal(nextSwing({ own: PIVOTS['60602.dat'], p: { position: FRAME_AT.position, rotation: 1 }, targets: [{ id: 1, connectors: [pane] }] }), null);
  assert.equal(nextSwing({ own: PIVOTS['60623.dat'], p: { position: { x: 500, y: 0, z: 0 }, rotation: 0 }, targets: [{ id: 1, connectors: placedConnectors(PIVOTS['60596.dat'], FRAME_AT) }] }), null);
});

test('a door near a frame snaps into the nearer hinge side; far away or the wrong family it does not', () => {
  const frame = { id: 4, connectors: placedConnectors(PIVOTS['60596.dat'], { position: { x: 0, y: -144, z: 0 }, rotation: 0 }) };
  const down = (x) => ({ origin: { x, y: -300, z: 5 }, dir: { x: 0, y: 1, z: 0 } });
  const left = connectionPlacement({ own: PIVOTS['60623.dat'], targets: [frame], ray: down(-20) });
  assert.deepEqual([left.position, left.rotation, left.swing, left.target], [{ x: -32, y: -144, z: 5 }, 0, 0, 4]);
  const right = connectionPlacement({ own: PIVOTS['60623.dat'], targets: [frame], ray: down(25), rotation: 3 });
  assert.deepEqual([right.position, right.rotation], [{ x: 32, y: -144, z: 5 }, 2]);
  const open = connectionPlacement({ own: PIVOTS['60623.dat'], targets: [frame], ray: down(-20), step: 1 });
  assert.deepEqual([open.rotation, open.swing], [3, 45]);
  // a tap on the frame's side face, half way up, finds the hinge line too
  assert.ok(segmentDistance({ origin: { x: -32, y: -70, z: 300 }, dir: { x: 0, y: 0, z: -1 } }, frame.connectors[0].at, { x: 0, y: 1, z: 0 }, 68) < 1);
  assert.equal(connectionPlacement({ own: PIVOTS['60623.dat'], targets: [frame], ray: down(300) }), null);
  assert.equal(connectionPlacement({ own: PIVOTS['30178c01.dat'], targets: [frame], ray: down(-20) }), null);
  assert.equal(fits(PIVOTS['60623.dat'][0], PIVOTS['3853.dat'][0]), false);
  assert.equal(fits(PIVOTS['60623.dat'][0], { kind: 'round', gender: 'F' }), false);
});

test('the table: frames need nothing, doors need a frame; hinged parts are measured exactly; LDraw data stays first', () => {
  assert.equal(needsFrame(PIVOTS['60596.dat']), false);
  assert.equal(needsFrame([]), false);
  assert.equal(hinged('60623.DAT'), true);
  assert.equal(hinged('3001.dat'), false);
  assert.deepEqual(connectorsOf('60623.dat', ''), PIVOTS['60623.dat']);
  const withHole = connectorsOf('60596.dat', '1 16 0 0 0 1 0 0 0 1 0 0 0 1 connhole.dat');
  assert.equal(withHole.length, 3);
  assert.equal(withHole[0].kind, 'round');
});

test('a swing of 45 degrees: matrices, turns from degrees and matrices, the model checks it', () => {
  const half = rotationMatrix(0, 45);
  assert.deepEqual(half.map((n) => Math.round(n * 1000) / 1000 + 0), [0.707, 0, 0.707, 0, 1, 0, -0.707, 0, 0.707]);
  assert.deepEqual(rotationMatrix(1, 0), rotationMatrix(1));
  assert.deepEqual(turnOf(-45), { rotation: 3, swing: 45 });
  assert.deepEqual(turnOf(450), { rotation: 1, swing: 0 });
  assert.deepEqual(turnOf(rotationMatrix(2, 45)), { rotation: 2, swing: 45 });
  assert.deepEqual(turnOf(rotationMatrix(3)), { rotation: 3, swing: 0 });
  assert.equal(turnOf([1, 0, 0, 0, -1, 0, 0, 0, 1]), null);
  const model = new Model();
  const door = model.add({ part: '60623', colour: 4, position: { x: -32, y: -144, z: 5 }, rotation: 3, swing: 45 });
  assert.equal(door.swing, 45);
  assert.equal('swing' in model.update(door.id, { swing: 0 }), false);
  assert.throws(() => model.add({ part: '60623', colour: 4, position: { x: 0, y: 0, z: 0 }, swing: 31 }), /swing/); // steps of 7.5 (#165)
  assert.equal(Model.fromJSON(JSON.parse(JSON.stringify({ parts: [door] }))).parts[0].swing, 45);
});

test('export and reimport keep a door half open in its frame', () => {
  const parts = [
    { part: '60596.dat', colour: 15, position: { x: 0, y: -144, z: 0 }, rotation: 0 },
    { part: '60623.dat', colour: 4, position: { x: -32, y: -144, z: 5 }, rotation: 3, swing: 45 },
  ];
  assert.match(partLines(parts)[1], /^1 4 -32 -144 5 0\.7071 0 -0\.7071 0 1 0 0\.7071 0 0\.7071 60623\.dat$/);
  const back = parseLdraw(writeLdr(parts, { name: 'Door' }));
  assert.deepEqual(back.skipped, []);
  assert.deepEqual(back.parts.map(({ part, colour, position, rotation, swing }) => ({ part, colour, position, rotation, ...(swing ? { swing } : {}) })), parts);
});

test("a hinged part's box is its body, not a box around its hinge; a swung one is turned", () => {
  const door = sizeFromBox({ min: { x: -4, y: 3, z: -7 }, max: { x: 67, y: 137, z: 7 } }, { exact: true });
  assert.deepEqual(door, { w: 4, d: 1, h: 137, ox: 31.5, oz: 0, hx: 35.5, hz: 7 });
  assert.deepEqual(partBox(door, { x: -32, y: -144, z: 5 }, 0), { min: { x: -36, y: -144, z: -2 }, max: { x: 35, y: -7, z: 12 } });
  const open = partBox(door, { x: -32, y: -144, z: 5 }, 3);
  assert.deepEqual([open.min.x, open.max.x, open.min.z, open.max.z], [-39, -25, 1, 72]);
  const half = partBox(door, { x: 0, y: 0, z: 0 }, 0, 45);
  assert.ok(half.min.z < -40 && half.min.x < 0); // 45 degrees turn +x towards -z (LDraw, seen from above)
  const garage = sizeFromBox({ min: { x: -60.5, y: -31.5, z: -58 }, max: { x: 20.5, y: 60.5, z: 58 } }, { exact: true });
  assert.equal(garage.top, -31.5);
  assert.equal(partBox(garage, { x: 0, y: -100, z: 0 }, 0).min.y, -131.5);
  // a plain brick turned 45 degrees gets the box around its turned footprint
  const brick = partBox({ w: 2, d: 2, h: 24 }, { x: 0, y: -24, z: 0 }, 0, 45);
  assert.ok(Math.abs(brick.max.x - 28.284) < 0.01);
});
