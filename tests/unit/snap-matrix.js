// The snap test matrix (#201): one table of every kind of connection, and one runner that checks the
// same aspects for each. A family's test file (tests/unit/snap-*.test.js) runs its rows with
// runFamily(); docs/CONNECTIONS.md is made from this table (tools/connections-doc.mjs).
//
// A row: { family, id, issue, source ('primitives' | 'table'), male, female, fit, wrong, range, turn?,
// sizes, place?, joints?, targetAt?, options?, stack? }
// - male / female: { part, text } (the part and the lines of its file that matter, hand-written like the
//   fixtures) and for the female where it stands ({ position, rotation, ... }); `at` picks the female's
//   connector the male goes on (its index, default 0);
// - place: how the app places the male: connections.js connectionPlacement unless the row gives its
//   own `place(own, targets, ray, options)` (bars, side studs, studs);
// - fit: the exact result ({ position, rotation, swing?, tilt?, bend? }) of placing the male near the
//   female's connector;
// - wrong: parts that must not go there ({ part, text, why });
// - range: the pointer this far (LDU) from the connector still snaps (`inside`), this far no more
//   (`outside`);
// - turn: { options, expect } placing again with these options (an angle, a roll) gives `expect`, and it
//   is still joined;
// - sizes: the parts' sizes ({ w, d, h }) for the stability check (a male held only by the connection);
// - stack: optional; a function for "several connections at once" with its own asserts.
// Every row is also saved and opened again (LDraw round trip) and placed, turned and undone (history).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { connectionPlacement, connectorsOf, jointsOf, placedConnectors } from '../../public/js/connections.js';
import { createHistory } from '../../public/js/history.js';
import { parseLdraw, writeLdr } from '../../public/js/ldraw-io.js';
import { Model } from '../../public/js/model.js';
import { checkStability } from '../../public/js/stability.js';
import { HINGE_ROWS } from './snap-rows/hinges.js';
import { SIDE_STUD_ROWS } from './snap-rows/side-studs.js';
import { BAR_ROWS } from './snap-rows/bars.js';
import { TECHNIC_ROWS } from './snap-rows/technic.js';
import { BALL_ROWS } from './snap-rows/balls.js';
import { STUD_ROWS } from './snap-rows/studs.js';
import { DOOR_ROWS } from './snap-rows/doors.js';
import { WHEEL_ROWS } from './snap-rows/wheels.js';
import { MINIFIG_ROWS } from './snap-rows/minifig.js';

/** Every row of the matrix; each family's rows live in tests/unit/snap-rows/. */
export const MATRIX = [...STUD_ROWS, ...SIDE_STUD_ROWS, ...TECHNIC_ROWS, ...HINGE_ROWS, ...BAR_ROWS, ...BALL_ROWS, ...DOOR_ROWS, ...WHEEL_ROWS, ...MINIFIG_ROWS];

const ray = (at, offset = 2) => ({ origin: { x: at.x + offset, y: at.y - 300, z: at.z }, dir: { x: 0, y: 1, z: 0 } });
const placeWith = (row) => row.place ?? ((own, targets, r, options) => connectionPlacement({ own, targets, ray: r, ...options }));
const pick = (result) => Object.fromEntries(Object.entries(result).filter(([k]) => ['position', 'rotation', 'swing', 'tilt', 'bend', 'bendAxis'].includes(k)));
const orientation = (p) => ({ rotation: p.rotation ?? 0, ...(p.swing ? { swing: p.swing } : {}), ...(p.tilt ? { tilt: p.tilt } : {}), ...(p.bend ? { bend: p.bend } : {}), ...(p.bend && p.bendAxis === 'z' ? { bendAxis: 'z' } : {}) });

/** The female placed, its connectors in the model, and the male's own connectors. */
function setUp(row) {
  const female = { id: 1, part: row.female.part, position: row.female.position, rotation: row.female.rotation ?? 0, ...(row.female.tilt ? { tilt: row.female.tilt } : {}) };
  const targets = [{ id: 1, connectors: placedConnectors(connectorsOf(row.female.part, row.female.text ?? '', new Map()), female) }];
  const own = connectorsOf(row.male.part, row.male.text ?? '', new Map());
  const point = row.targetAt?.(female); // a row's own target point (side studs, studs), else the female's connector
  const target = point ? { at: point } : targets[0].connectors.filter((c) => !row.female.kind || c.kind === row.female.kind)[row.female.at ?? 0];
  return { female, targets, own, target };
}

/** Runs every aspect of one matrix row as node tests. */
export function runRow(row) {
  const place = placeWith(row);
  if (row.fit === null) {
    // a place where the part must not go at all (a brick on a tile)
    test(`${row.id}: does not go there`, () => {
      const { targets, own, target } = setUp(row);
      assert.equal(place(own, targets, ray(target.at ?? target), row.options ?? {}), null);
    });
    return;
  }
  test(`${row.id}: fits, the exact place and turn`, () => {
    const { targets, own, target } = setUp(row);
    assert.ok(target, 'the female part has the connector');
    const found = place(own, targets, ray(target.at), row.options ?? {});
    assert.ok(found, 'it snaps');
    assert.deepEqual(pick(found), row.fit);
    assert.equal(found.target, 1);
  });
  test(`${row.id}: what does not fit does not snap`, () => {
    const { targets, target } = setUp(row);
    for (const w of row.wrong) {
      const own = connectorsOf(w.part, w.text ?? '', new Map());
      assert.equal(place(own, targets, ray(target.at), row.options ?? {}), null, w.why);
    }
  });
  if (row.range) test(`${row.id}: snaps within ${row.range.inside} LDU of the pointer, not ${row.range.outside} away`, () => {
    const { targets, own, target } = setUp(row);
    assert.ok(place(own, targets, ray(target.at, row.range.inside), row.options ?? {}), 'inside the range');
    assert.equal(place(own, targets, ray(target.at, row.range.outside), row.options ?? {}), null, 'outside the range');
  });
  if (row.turn) {
    test(`${row.id}: Turn gives the next step and it stays joined`, () => {
      const { targets, own, target } = setUp(row);
      const turned = place(own, targets, ray(target.at), { ...(row.options ?? {}), ...row.turn.options });
      assert.deepEqual(pick(turned), row.turn.expect);
      const male = { id: 2, part: row.male.part, ...pick(turned) };
      assert.deepEqual(joints(row, [targets[0], { id: 2, connectors: placedConnectors(own, male) }], [setUp(row).female, male]), [{ a: 1, b: 2 }]);
    });
  }
  if (row.byStuds) {
    // held by studs: the stability check finds the stud contact, no joint
    test(`${row.id}: held by its studs in the stability check`, () => {
      const { female, targets, own, target } = setUp(row);
      const male = { id: 2, part: row.male.part, ...pick(place(own, targets, ray(target.at ?? target), row.options ?? {})) };
      assert.deepEqual(checkStability([female, male], (p) => row.sizes[p]).floating, []);
    });
  } else test(`${row.id}: held by the connection alone in the stability check`, () => {
    const { female, targets, own } = setUp(row);
    const placed = place(own, targets, ray(setUp(row).target.at), row.options ?? {});
    const male = { id: 2, part: row.male.part, ...pick(placed) };
    const list = [targets[0], { id: 2, connectors: placedConnectors(own, male) }];
    const found = joints(row, list, [female, male]);
    assert.deepEqual(found, [{ a: 1, b: 2 }]);
    const sizeOf = (p) => row.sizes[p];
    // lifted off whatever it might stand on: only the joint holds it
    const lifted = { ...male, position: { ...male.position, y: male.position.y - 0.5 } };
    const parts = [female, lifted];
    assert.deepEqual(checkStability(parts, sizeOf, found).floating.filter((id) => id === 2), []);
  });
  test(`${row.id}: saved and opened again, both parts are exactly where they were`, () => {
    const { female, targets, own, target } = setUp(row);
    const male = { part: row.male.part, colour: 4, ...pick(place(own, targets, ray(target.at), row.options ?? {})) };
    const parts = [{ ...female, colour: 15 }, male].map(({ id, ...p }) => p); // eslint-disable-line no-unused-vars
    const back = parseLdraw(writeLdr(parts, { name: row.id, today: '2026-12-25' }));
    assert.deepEqual(back.skipped, []);
    assert.deepEqual(back.parts.map((p) => ({ part: p.part, position: p.position, ...orientation(p) })), parts.map((p) => ({ part: p.part, position: p.position, ...orientation(p) })));
  });
  test(`${row.id}: placing it, and turning it, are undone and redone`, () => {
    const { female, targets, own, target } = setUp(row);
    const model = new Model();
    const history = createHistory(model);
    model.add({ ...female, colour: 15 });
    const placed = pick(place(own, targets, ray(target.at), row.options ?? {}));
    const male = model.add({ part: row.male.part, colour: 4, ...placed });
    const afterTurn = row.turn ? pick(place(own, targets, ray(target.at), { ...(row.options ?? {}), ...row.turn.options })) : { position: { ...placed.position, y: placed.position.y - 8 } };
    model.update(male.id, { swing: 0, tilt: 0, bend: 0, ...afterTurn });
    history.undo();
    assert.deepEqual({ position: model.get(male.id).position, ...orientation(model.get(male.id)) }, { position: placed.position, ...orientation(placed) });
    history.undo();
    assert.equal(model.get(male.id), null);
    history.redo();
    history.redo();
    assert.deepEqual({ position: model.get(male.id).position, ...orientation(model.get(male.id)) }, { position: afterTurn.position, ...orientation({ ...placed, swing: 0, tilt: 0, bend: 0, ...afterTurn }) });
  });
  if (row.stack) test(`${row.id}: several connections at once`, row.stack);
}

/** The joints of placed parts by the row's rule (jointsOf unless the row has its own: `joints(list, parts)`). */
function joints(row, list, parts) {
  const found = row.joints ? row.joints(list, parts) : jointsOf(list);
  return [...new Map(found.map((j) => [`${j.a} ${j.b}`, j])).values()];
}

/** Runs every row of a family. */
export function runFamily(name) {
  const rows = MATRIX.filter((r) => r.family === name);
  test(`the matrix has rows for ${name}`, () => assert.ok(rows.length > 0));
  for (const row of rows) runRow(row);
}
