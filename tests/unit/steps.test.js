import { test } from 'node:test';
import assert from 'node:assert/strict';
import { autoSteps, hasSteps, MAX_PARTS, mergeSteps, moveStep, splitStep, stepChanges, stepIds, stepInventory, stepsOf } from '../../public/js/steps.js';

const part = (id, y, extra = {}) => ({ id, part: '3001.dat', colour: 4, position: { x: 0, y, z: 0 }, rotation: 0, ...extra });

test('automatic steps follow the build order: a new step per level and after MAX_PARTS parts', () => {
  const parts = [part(1, -24), part(2, -24), part(3, -48), part(4, -24)];
  assert.deepEqual(stepIds(autoSteps(parts)), [[1, 2], [3], [4]]);
  const many = Array.from({ length: MAX_PARTS + 2 }, (_, i) => part(i + 1, -8));
  assert.deepEqual(autoSteps(many).map((s) => s.length), [MAX_PARTS, 2]);
  assert.deepEqual(autoSteps([]), []);
});

test('numbered steps come first, by number, then the parts without a number', () => {
  const parts = [part(1, -24, { step: 5 }), part(2, -24, { step: 2 }), part(3, -48), part(4, -24, { step: 5 })];
  assert.equal(hasSteps(parts), true);
  assert.equal(hasSteps([part(1, 0)]), false);
  assert.deepEqual(stepIds(stepsOf(parts)), [[2], [1, 4], [3]]);
});

test('split, merge and move steps; edits that make no sense change nothing', () => {
  const steps = [[1, 2, 3], [4], [5]];
  assert.deepEqual(splitStep(steps, 0, [2]), [[1, 3], [2], [4], [5]]);
  assert.equal(splitStep(steps, 0, [1, 2, 3]), steps); // nothing would be left
  assert.equal(splitStep(steps, 0, [9]), steps);
  assert.deepEqual(mergeSteps(steps, 1), [[1, 2, 3], [4, 5]]);
  assert.equal(mergeSteps(steps, 2), steps);
  assert.equal(mergeSteps(steps, -1), steps);
  assert.deepEqual(moveStep(steps, 2, -1), [[1, 2, 3], [5], [4]]);
  assert.deepEqual(moveStep(steps, 0, 1), [[4], [1, 2, 3], [5]]);
  assert.equal(moveStep(steps, 0, -1), steps);
  assert.equal(moveStep(steps, 2, 1), steps);
  assert.equal(moveStep(steps, 5, -1), steps);
});

test('step changes list only the parts whose number differs; the inventory counts per part and colour', () => {
  const parts = [part(1, 0, { step: 1 }), part(2, 0), part(3, 0, { colour: 1 })];
  assert.deepEqual(stepChanges(parts, [[1, 2], [3]]), [{ id: 2, step: 1 }, { id: 3, step: 2 }]);
  assert.deepEqual(stepInventory(parts), [{ part: '3001.dat', colour: 4, count: 2 }, { part: '3001.dat', colour: 1, count: 1 }]);
});
