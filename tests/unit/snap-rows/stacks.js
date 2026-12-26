// "Several connections at once" for the snap matrix (#201): a part held by studs and a pin, two hinges,
// a group of bricks moved as one on studs (#210).
import assert from 'node:assert/strict';
import { connectionPlacement, connectorsOf, jointsOf, placedConnectors } from '../../../public/js/connections.js';
import { checkStability } from '../../../public/js/stability.js';
import { createHistory } from '../../../public/js/history.js';
import { Model } from '../../../public/js/model.js';
import { backed, groupLanding, nextTo, partBox, placedStuds, placement, standsOn } from '../../../public/js/snap.js';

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

/**
 * The spot inside a wall (#236): a finger on the front of a wall two bricks high, over the gap behind it.
 * Next to the upper brick's face the part would float, so the aim may not stay there; the gap behind the
 * wall stands on the ground right next to it and is taken; the ground far behind is not "right behind";
 * the top of the wall is where it stacks when nothing behind fits.
 */
export function wallGap() {
  const sizes = { '3010.dat': { w: 4, d: 1, h: 24 }, '3004.dat': { w: 2, d: 1, h: 24 } };
  const wall = [-24, -48].map((y) => partBox(sizes['3010.dat'], { x: 0, y, z: -30 }, 0));
  const put = (x, z, surface) => placement({ x, z, surface }, sizes['3004.dat'], 1, wall);
  const beside = put(10, -60, -24); // next to the upper brick's outer face, at its level
  assert.ok(beside.valid, 'free, so only the support check can refuse it');
  assert.equal(standsOn(beside.box, wall), false, 'nothing under it: it would float');
  const gap = put(-30, 0, 0); // the gap behind the wall, on the ground
  assert.ok(gap.valid);
  assert.equal(standsOn(gap.box, wall), true);
  assert.equal(nextTo(gap.box, wall[1]), true, 'right behind the wall');
  const back = partBox(sizes['3010.dat'], { x: 0, y: -24, z: 30 }, 0); // the back wall closes it off
  const away = { x: -0.6, y: 0.5, z: 0.8 }; // the finger's ray, from the front over the gap
  assert.equal(backed(gap.box, away, [...wall, back]), true, 'the back wall is right behind the gap');
  assert.equal(backed(gap.box, away, wall), false, 'without a back wall nothing closes it off');
  assert.equal(backed(gap.box, { x: 0, y: 1, z: 0 }, [back]), false, 'a ray straight down: no far side');
  const far = put(-30, 120, 0); // the ground six studs behind
  assert.equal(standsOn(far.box, wall), true);
  assert.equal(nextTo(far.box, wall[1]), false, 'too far behind the wall to be meant');
  const top = put(0, -30, -48); // on the wall's top (the upper brick's top is at -48)
  assert.equal(standsOn(top.box, wall), true, 'it stands on the upper brick');
  assert.equal(standsOn(put(0, -30, -72).box, wall), false, 'a level too high: in the air');
}

/**
 * A plate across two wheel holders with a stud of plate between them (#239): on the studs of both at once it
 * fits and stands; at the plate's level, where the ray meets it in the gap, it overlaps both holders.
 */
export function plateOnHolders() {
  const sizes = { '4600.dat': { w: 3, d: 2, h: 10, studs: [-10, 10].flatMap((x) => [-10, 10].map((z) => ({ x, y: 0, z }))) }, '3020.dat': { w: 4, d: 2, h: 8 } };
  const holders = [-40, 20].map((z) => ({ part: '4600.dat', position: { x: 0, y: -10, z }, rotation: 0 }));
  const boxes = holders.map((q) => partBox(sizes['4600.dat'], q.position, 0));
  const studs = holders.flatMap((q) => placedStuds(sizes['4600.dat'], q));
  const low = placement({ x: 0, z: -10, surface: 0 }, sizes['3020.dat'], 1, boxes);
  assert.equal(low.valid, false, 'on the plate below, in the gap, it overlaps the holders');
  const up = placement({ x: 0, z: -10, surface: -10, studs }, sizes['3020.dat'], 1, boxes);
  assert.ok(up.valid, up.reason);
  assert.equal(up.position.y, -18);
  assert.ok(boxes.every((b) => up.box.min.z < b.max.z && up.box.max.z > b.min.z), 'it lies on both holders');
  assert.equal(standsOn(up.box, boxes), true);
}
