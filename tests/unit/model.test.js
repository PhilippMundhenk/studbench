import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Model, normalizeRotation, rotationMatrix } from '../../public/js/model.js';

const brick = { part: '3001.dat', colour: 4, position: { x: 0, y: -24, z: 0 } };

test('parts are added with ids, copied out and reported to listeners', () => {
  const model = new Model();
  const changes = [];
  const stop = model.subscribe((c) => changes.push(c));
  const a = model.add(brick);
  const b = model.add({ ...brick, part: '3023', colour: 1, rotation: 5 });
  assert.equal(a.id, 1);
  assert.equal(b.id, 2);
  assert.equal(b.part, '3023.dat');
  assert.equal(b.rotation, 1);
  assert.equal(model.size, 2);
  model.parts[0].position.x = 99; // a copy
  model.get(1).position.x = 99;
  assert.equal(model.get(1).position.x, 0);
  assert.equal(model.get(7), null);
  assert.deepEqual(changes.map((c) => c.type), ['add', 'add']);
  assert.equal(changes[0].before, undefined);
  stop();
  model.add(brick);
  assert.equal(changes.length, 2);
});

test('update changes fields and reports the part before and after', () => {
  const model = new Model();
  const changes = [];
  model.subscribe((c) => changes.push(c));
  model.add({ ...brick, part: '3001.DAT' });
  const moved = model.update(1, { position: { x: 20 }, rotation: -1 });
  assert.deepEqual(moved.position, { x: 20, y: -24, z: 0 });
  assert.equal(moved.rotation, 3);
  assert.equal(moved.part, '3001.dat');
  assert.equal(changes[1].type, 'update');
  assert.equal(changes[1].before.position.x, 0);
  assert.equal(model.update(1, { colour: 14 }).colour, 14);
  assert.throws(() => model.update(9, {}), /no part 9/);
});

test('remove and clear report what went; ids can be given back', () => {
  const model = new Model();
  const changes = [];
  model.subscribe((c) => changes.push(c));
  model.add(brick);
  model.add(brick);
  const gone = model.remove(1);
  assert.equal(gone.id, 1);
  assert.equal(changes.at(-1).type, 'remove');
  assert.throws(() => model.remove(1), /no part 1/);
  assert.equal(model.add({ ...gone }).id, 1); // undo of a remove
  assert.throws(() => model.add({ ...brick, id: 2 }), /exists already/);
  assert.equal(model.add(brick).id, 3);
  model.clear();
  assert.equal(model.size, 0);
  assert.equal(changes.at(-1).type, 'clear');
  assert.equal(model.add(brick).id, 1);
});

test('invalid parts are refused', () => {
  const model = new Model();
  assert.throws(() => model.add({ ...brick, part: '../x' }), /not a part name/);
  assert.throws(() => model.add({ ...brick, part: 7 }), /not a part name/);
  assert.throws(() => model.add({ ...brick, colour: -1 }), /colour/);
  assert.throws(() => model.add({ ...brick, colour: 1.5 }), /colour/);
  assert.throws(() => model.add({ ...brick, position: { x: 0, y: 'a', z: 0 } }), /position\.y/);
  assert.throws(() => model.add({ ...brick, position: undefined }), /position\.x/);
  assert.equal(model.size, 0);
});

test('inventory counts per part and colour', () => {
  const model = new Model();
  model.add(brick);
  model.add(brick);
  model.add({ ...brick, colour: 1 });
  assert.deepEqual(model.inventory(), [
    { part: '3001.dat', colour: 4, count: 2 },
    { part: '3001.dat', colour: 1, count: 1 },
  ]);
});

test('toJSON and fromJSON round-trip', () => {
  const model = new Model();
  model.add(brick);
  model.add({ ...brick, rotation: 2, position: { x: 20, y: -48, z: 10 } });
  const copy = Model.fromJSON(JSON.parse(JSON.stringify(model)));
  assert.deepEqual(copy.parts, model.parts);
  assert.equal(Model.fromJSON(null).size, 0);
  assert.equal(Model.fromJSON({}).size, 0);
});

test('rotations are quarter turns with LDraw matrices', () => {
  assert.equal(normalizeRotation(4), 0);
  assert.equal(normalizeRotation(-1), 3);
  assert.equal(normalizeRotation(1.2), 1);
  assert.deepEqual(rotationMatrix(0), [1, 0, 0, 0, 1, 0, 0, 0, 1]);
  assert.deepEqual(rotationMatrix(1), [0, 0, 1, 0, 1, 0, -1, 0, 0]);
  assert.deepEqual(rotationMatrix(2), [-1, 0, 0, 0, 1, 0, 0, 0, -1]);
  assert.deepEqual(rotationMatrix(-1), [0, 0, -1, 0, 1, 0, 1, 0, 0]);
  // each matrix turns (1, 0, 0) a quarter further: x → -z → -x → z (LDraw, seen from above)
  const turn = (m, v) => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
  assert.deepEqual(turn(rotationMatrix(1), [1, 0, 0]), [0, 0, -1]);
});

test('groups: a part may belong to a named group; names are checked, listed and found free (#38)', () => {
  const model = new Model();
  const a = model.add({ part: '3001', colour: 4, position: { x: 0, y: -24, z: 0 }, group: ' Tower ' });
  assert.equal(a.group, 'Tower');
  const b = model.add({ part: '3001', colour: 4, position: { x: 40, y: -24, z: 0 } });
  assert.equal('group' in b, false);
  assert.throws(() => model.add({ part: '3001', colour: 4, position: { x: 0, y: 0, z: 0 }, group: '  ' }), /group name/);
  assert.throws(() => model.add({ part: '3001', colour: 4, position: { x: 0, y: 0, z: 0 }, group: 3 }), /group name/);
  assert.deepEqual(model.groups, ['Tower']);
  assert.deepEqual(model.groupIds('Tower'), [a.id]);
  assert.deepEqual(model.groupIds(null), []);
  assert.equal(model.freeGroupName(), 'Group 1');
  assert.equal(model.freeGroupName('Tower'), 'Tower 2');
  assert.equal(model.freeGroupName('Wall'), 'Wall');
  model.update(b.id, { group: 'Group 1' });
  assert.equal(model.freeGroupName(), 'Group 2');
  assert.equal('group' in model.update(b.id, { group: null }), false);
  assert.equal(model.update(a.id, { colour: 1 }).group, 'Tower'); // other changes keep the group
});

test('batch: changes made together carry one batch id and label; nested batches join', () => {
  const model = new Model();
  const seen = [];
  model.subscribe((c) => seen.push(c.batch));
  model.add({ part: '3001', colour: 4, position: { x: 0, y: -24, z: 0 } });
  const result = model.batch(() => {
    model.add({ part: '3001', colour: 4, position: { x: 40, y: -24, z: 0 } });
    model.batch(() => model.remove(1), 'inner');
    return 'done';
  }, 'pasting 2 parts');
  assert.equal(result, 'done');
  assert.equal(seen[0], undefined);
  assert.deepEqual(seen[1], { id: 1, label: 'pasting 2 parts' });
  assert.deepEqual(seen[2], seen[1]);
  assert.throws(() => model.batch(() => { throw new Error('x'); }), /x/);
  model.add({ part: '3001', colour: 4, position: { x: 80, y: -24, z: 0 } });
  assert.equal(seen[3], undefined); // a failed batch does not leak into the next change
});

test('steps: a part may carry its building step; it is checked and can be taken away (#44)', () => {
  const model = new Model();
  const a = model.add({ part: '3001', colour: 4, position: { x: 0, y: -24, z: 0 }, step: 2 });
  assert.equal(a.step, 2);
  assert.equal('step' in model.add({ part: '3001', colour: 4, position: { x: 0, y: 0, z: 0 } }), false);
  assert.throws(() => model.add({ part: '3001', colour: 4, position: { x: 0, y: 0, z: 0 }, step: 0 }), /step number/);
  assert.throws(() => model.add({ part: '3001', colour: 4, position: { x: 0, y: 0, z: 0 }, step: 1.5 }), /step number/);
  assert.equal(model.update(a.id, { step: 3 }).step, 3);
  assert.equal('step' in model.update(a.id, { step: null }), false);
});
