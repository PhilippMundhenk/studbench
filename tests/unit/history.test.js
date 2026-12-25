import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Model } from '../../public/js/model.js';
import { createHistory, historyAction } from '../../public/js/history.js';

const brick = (x = 0, extra = {}) => ({ part: '3001.dat', colour: 4, position: { x, y: -24, z: 0 }, ...extra });

function setup(options) {
  const model = new Model();
  return { model, history: createHistory(model, options) };
}

test('undo and redo of placing a part', () => {
  const { model, history } = setup();
  assert.equal(history.canUndo, false);
  assert.equal(history.undo(), null);
  assert.equal(history.redo(), null);
  model.add(brick());
  assert.equal(history.canUndo, true);
  assert.equal(history.undo(), 'placing Brick 2 x 4, Red');
  assert.equal(model.size, 0);
  assert.equal(history.canRedo, true);
  assert.equal(history.redo(), 'placing Brick 2 x 4, Red');
  assert.deepEqual(model.get(1).position, { x: 0, y: -24, z: 0 }); // the same id comes back
});

test('undo of a delete brings the part back with its id and place', () => {
  const { model, history } = setup();
  model.add(brick(0));
  model.add(brick(100));
  model.remove(1);
  assert.equal(history.undo(), 'deleting Brick 2 x 4, Red');
  assert.equal(model.get(1).position.x, 0);
  assert.equal(model.size, 2);
  assert.equal(history.redo(), 'deleting Brick 2 x 4, Red');
  assert.equal(model.get(1), null);
});

test('moving, turning and colour changes are undone and redone', () => {
  const { model, history } = setup();
  model.add(brick());
  model.update(1, { position: { x: 40 } });
  model.update(1, { rotation: 1 });
  model.update(1, { colour: 1 });
  assert.equal(history.undo(), 'the colour of Brick 2 x 4, Blue');
  assert.equal(model.get(1).colour, 4);
  assert.equal(history.undo(), 'turning Brick 2 x 4, Red');
  assert.equal(model.get(1).rotation, 0);
  assert.equal(history.undo(), 'moving Brick 2 x 4, Red');
  assert.equal(model.get(1).position.x, 0);
  history.redo();
  history.redo();
  history.redo();
  assert.deepEqual([model.get(1).position.x, model.get(1).rotation, model.get(1).colour], [40, 1, 1]);
});

test('a new change empties the redo stack', () => {
  const { model, history } = setup();
  model.add(brick());
  history.undo();
  model.add(brick(60));
  assert.equal(history.canRedo, false);
});

test('the history is bounded', () => {
  const { model, history } = setup({ limit: 3 });
  for (let i = 0; i < 5; i += 1) model.add(brick(i * 100));
  assert.equal(history.size, 3);
  while (history.canUndo) history.undo();
  assert.equal(model.size, 2); // the two oldest steps are gone
});

test('New and loading empty the history; the parts a file adds are no steps', () => {
  const { model, history } = setup();
  model.add(brick());
  history.undo();
  model.clear();
  assert.equal(history.canUndo, false);
  assert.equal(history.canRedo, false);
  model.clear();
  model.add(brick(0));
  model.add(brick(100));
  assert.equal(history.canUndo, false);
  return new Promise((done) => queueMicrotask(() => queueMicrotask(() => {
    model.add(brick(200));
    assert.equal(history.size, 1); // the next change after the load is a step again
    done();
  })));
});

test('listeners hear about every change of the stacks and can stop', () => {
  const { model, history } = setup();
  let n = 0;
  const stop = history.onChange(() => { n += 1; });
  model.add(brick());
  history.undo();
  history.redo();
  assert.equal(n, 3);
  stop();
  history.undo();
  assert.equal(n, 3);
});

test('the keys: Ctrl+Z, Ctrl+Shift+Z and Ctrl+Y, not in form fields', () => {
  const key = (k, o = {}) => ({ key: k, ctrlKey: true, target: { tagName: 'BODY' }, ...o });
  assert.equal(historyAction(key('z')), 'undo');
  assert.equal(historyAction(key('Z', { shiftKey: true })), 'redo');
  assert.equal(historyAction(key('y')), 'redo');
  assert.equal(historyAction(key('y', { shiftKey: true })), null);
  assert.equal(historyAction(key('z', { ctrlKey: false, metaKey: true })), 'undo');
  assert.equal(historyAction(key('z', { ctrlKey: false })), null);
  assert.equal(historyAction(key('z', { altKey: true })), null);
  assert.equal(historyAction(key('a')), null);
  assert.equal(historyAction(key('z', { target: { tagName: 'INPUT' } })), null);
});

test('a batch is one step: undo and redo take all of its changes back and forth (#38)', () => {
  const { model, history } = setup();
  model.add(brick(0));
  model.batch(() => {
    model.add(brick(100));
    model.update(1, { group: 'Wall', position: { x: 20 } });
    model.remove(2);
    model.add(brick(200, { group: 'Wall' }));
  }, 'pasting 2 parts');
  assert.equal(history.size, 2);
  assert.equal(history.undo(), 'pasting 2 parts');
  assert.deepEqual(model.parts.map((p) => [p.id, p.position.x, p.group ?? null]), [[1, 0, null]]);
  assert.equal(history.redo(), 'pasting 2 parts');
  assert.deepEqual(model.parts.map((p) => [p.id, p.position.x, p.group ?? null]), [[1, 20, 'Wall'], [3, 200, 'Wall']]);
  model.batch(() => model.update(1, { group: null }));
  assert.equal(history.undo(), '1 changes');
  model.update(1, { group: null });
  assert.equal(history.undo(), 'the group of Brick 2 x 4, Red');
});

test('a change of building steps is undone and redone (#44)', () => {
  const model = new Model();
  const history = createHistory(model);
  const p = model.add({ part: '3001', colour: 4, position: { x: 0, y: -24, z: 0 }, step: 1 });
  model.update(p.id, { step: 2 });
  history.undo();
  assert.equal(model.get(p.id).step, 1);
  history.redo();
  assert.equal(model.get(p.id).step, 2);
});

test('a door swung open and a part tipped over are undone and redone with their swing and tilt (#164)', () => {
  const { model, history } = setup();
  model.add(brick(0));
  model.update(1, { position: { y: -20 }, tilt: 2 });
  model.update(1, { swing: 45 });
  assert.equal(history.undo(), 'turning Brick 2 x 4, Red');
  assert.equal('swing' in model.get(1), false);
  assert.equal(model.get(1).tilt, 2);
  assert.equal(history.undo(), 'turning Brick 2 x 4, Red');
  assert.equal('tilt' in model.get(1), false);
  assert.equal(model.get(1).position.y, -24);
  history.redo();
  assert.equal(model.get(1).tilt, 2);
});

test('a hinge bent is undone and redone with its bend (#165)', () => {
  const { model, history } = setup();
  model.add(brick(0));
  model.update(1, { bend: 22.5, bendAxis: 'z' });
  assert.match(history.undo(), /^turning /);
  assert.equal('bend' in model.get(1), false);
  history.redo();
  assert.deepEqual([model.get(1).bend, model.get(1).bendAxis], [22.5, 'z']);
});
