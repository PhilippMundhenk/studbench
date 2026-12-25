// "Several connections at once" for the snap matrix (#201): a part held by studs and a pin, two hinges,
// a group of bricks moved as one on studs (#210).
import assert from 'node:assert/strict';
import { connectionPlacement, connectorsOf, jointsOf, placedConnectors } from '../../../public/js/connections.js';
import { checkStability } from '../../../public/js/stability.js';
import { createHistory } from '../../../public/js/history.js';
import { Model } from '../../../public/js/model.js';
import { groupLanding, partBox } from '../../../public/js/snap.js';

const ALONG_X = '0 1 0 -1 0 0 0 0 1';
const BACK_X = '0 -1 0 1 0 0 0 0 1';
const HOLE_BRICK = '1 16 0 10 10 1 0 0 0 0 1 0 -1 0 peghole.dat\n1 16 0 10 -10 1 0 0 0 0 1 0 1 0 peghole.dat'; // 3700
const PIN = `1 16 0 0 0 ${ALONG_X} connect.dat\n1 16 0 0 0 ${BACK_X} connect.dat`; // 3673
const down = (at) => ({ origin: { x: at.x + 2, y: at.y - 300, z: at.z }, dir: { x: 0, y: 1, z: 0 } });

/** A Technic brick on a brick's studs, a pin in its hole: everything held, no weak joint. */
export function studsAndPin() {
  const brick = { id: 1, part: '3001.dat', position: { x: 0, y: -24, z: 0 }, rotation: 0 };
  const technic = { id: 2, part: '3700.dat', position: { x: 0, y: -48, z: 10 }, rotation: 0 };
  const hole = { id: 2, connectors: placedConnectors(connectorsOf('3700.dat', HOLE_BRICK, new Map()), technic) };
  const own = connectorsOf('3673.dat', PIN, new Map());
  const into = connectionPlacement({ own, targets: [hole], ray: down(hole.connectors[0].at) });
  const pin = { id: 3, part: '3673.dat', position: into.position, rotation: into.rotation };
  const joints = jointsOf([hole, { id: 3, connectors: placedConnectors(own, pin) }]);
  assert.deepEqual(joints, [{ a: 2, b: 3 }]);
  const sizes = { '3001.dat': { w: 4, d: 2, h: 24 }, '3700.dat': { w: 2, d: 1, h: 24 }, '3673.dat': { w: 2, d: 1, h: 8 } };
  const parts = [brick, technic, { ...pin, position: { ...pin.position, y: pin.position.y - 30 } }]; // the pin off any studs
  assert.deepEqual(checkStability(parts, (p) => sizes[p], joints), { floating: [], weak: [] });
  // without its studs (lifted) the Technic brick and the pin with it float
  const lifted = [brick, { ...technic, position: { ...technic.position, y: -60 } }, parts[2]];
  assert.deepEqual(checkStability(lifted, (p) => sizes[p], joints).floating, [2, 3]);
}

/** Two hinge tops on two bases at once: each bends on its own and stays joined. */
export function twoHinges() {
  const bases = [{ id: 1, position: { x: 0, y: -24, z: 0 } }, { id: 2, position: { x: 60, y: -24, z: 0 } }]
    .map((b) => ({ ...b, part: '3937.dat', rotation: 0 }));
  const targets = bases.map((b) => ({ id: b.id, connectors: placedConnectors(connectorsOf('3937.dat', '', new Map()), b) }));
  const own = connectorsOf('3938.dat', '', new Map());
  const up = connectionPlacement({ own, angle: 45, targets, ray: down(targets[0].connectors[0].at) });
  const flat = connectionPlacement({ own, targets, ray: down(targets[1].connectors[0].at) });
  assert.deepEqual([up.target, up.bend, flat.target, flat.bend], [1, 45, 2, undefined]);
  const tops = [{ id: 3, ...up }, { id: 4, ...flat }].map((t) => ({ id: t.id, connectors: placedConnectors(own, t) }));
  assert.deepEqual(jointsOf([...targets, ...tops]).sort((a, b) => a.a - b.a), [{ a: 1, b: 3 }, { a: 2, b: 4 }]);
}

/**
 * A group of three bricks moved as one (#210): a row slid one stud and a stack put on a brick land on
 * studs, keep their shape, float nowhere, and the move is one undo step.
 */
export function groupMoves() {
  const sizes = { '3001.dat': { w: 4, d: 2, h: 24 }, '3003.dat': { w: 2, d: 2, h: 24 } };
  const sizeOf = (p) => sizes[p];
  const model = new Model();
  const history = createHistory(model);
  model.add({ part: '3001.dat', colour: 1, position: { x: 60, y: -24, z: 60 } });
  const row = [-40, 0, 40].map((x) => model.add({ part: '3003.dat', colour: 4, position: { x, y: -24, z: 0 } }));
  const stack = [-24, -48, -72].map((y) => model.add({ part: '3003.dat', colour: 14, position: { x: -100, y, z: 60 } }));
  /** Moves `group` by (dx, dz) as the editor does: landed as one, as one step. */
  const move = (group, dx, dz, drop) => {
    const moving = new Set(group.map((p) => p.id));
    const others = model.parts.filter((p) => !moving.has(p.id)).map((p) => partBox(sizes[p.part], p.position, p.rotation));
    const moved = group.map((p) => model.get(p.id)).map((p) => ({ ...p, position: { ...p.position, x: p.position.x + dx, z: p.position.z + dz } }));
    const land = groupLanding(moved.map((p) => partBox(sizes[p.part], p.position, p.rotation)), others, { drop });
    assert.ok(land.valid, land.reason);
    model.batch(() => { for (const p of moved) model.update(p.id, { position: { ...p.position, y: p.position.y + land.dy } }); }, 'move');
  };
  const at = (group) => group.map((p) => model.get(p.id).position);
  move(row, 0, 20, true); // one stud sideways: still on the baseplate
  assert.deepEqual(at(row), [-40, 0, 40].map((x) => ({ x, y: -24, z: 20 })));
  move(stack, 160, 0, true); // the stack onto the brick: one level up, its shape kept
  assert.deepEqual(at(stack), [-48, -72, -96].map((y) => ({ x: 60, y, z: 60 })));
  assert.deepEqual(checkStability(model.parts, sizeOf), { floating: [], weak: [] });
  history.undo(); // one step brings the whole stack back
  assert.deepEqual(at(stack), [-24, -48, -72].map((y) => ({ x: -100, y, z: 60 })));
  history.undo();
  assert.deepEqual(at(row), [-40, 0, 40].map((x) => ({ x, y: -24, z: 0 })));
}
