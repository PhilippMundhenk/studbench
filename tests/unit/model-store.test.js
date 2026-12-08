import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deleteModel, listModels, loadModel, readAuthor, readCurrent, saveModel, writeAuthor, writeCurrent } from '../../public/js/model-store.js';

function fake(limit = Infinity) {
  const data = new Map();
  return {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => {
      if (String(v).length > limit) throw new Error('quota');
      data.set(k, String(v));
    },
  };
}

test('the current model is kept and read back', () => {
  const s = fake();
  assert.equal(readCurrent(s), null);
  assert.equal(writeCurrent(s, 'House', '0 House\n'), '');
  assert.deepEqual(readCurrent(s), { name: 'House', ldr: '0 House\n' });
  s.setItem('studbench.current', 'not json');
  assert.equal(readCurrent(s), null);
  s.setItem('studbench.current', '{"name":1}');
  assert.equal(readCurrent(s), null);
});

test('the author is kept', () => {
  const s = fake();
  assert.equal(readAuthor(s), '');
  writeAuthor(s, 'A');
  assert.equal(readAuthor(s), 'A');
});

test('named models are listed sorted, loaded and removed', () => {
  const s = fake();
  assert.deepEqual(listModels(s), []);
  saveModel(s, 'b', 'B');
  saveModel(s, 'a', 'A');
  assert.deepEqual(listModels(s), ['a', 'b']);
  assert.equal(loadModel(s, 'a'), 'A');
  assert.equal(loadModel(s, 'zz'), null);
  deleteModel(s, 'a');
  assert.deepEqual(listModels(s), ['b']);
});

test('a full storage gives a message instead of an exception', () => {
  const s = fake(5);
  assert.match(writeCurrent(s, 'x', 'too long to keep'), /would not keep/);
  assert.match(saveModel(s, 'x', 'too long to keep'), /would not keep/);
});
