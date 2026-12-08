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

// ---- thumbnails, rename and duplicate (#43) ----
import { freeName, MAX_THUMB, duplicateModel, readThumbs, renameModel, saveThumb } from '../../public/js/model-store.js';

const PNG = 'data:image/png;base64,AAAA';

test('thumbnails are kept per model, only small PNGs, and go with the model', () => {
  const s = fake();
  assert.deepEqual(readThumbs(s), {});
  assert.equal(saveThumb(s, 'House', PNG), '');
  assert.deepEqual(readThumbs(s), { House: PNG });
  assert.match(saveThumb(s, 'House', 'data:image/png;base64,' + 'A'.repeat(MAX_THUMB)), /too large/);
  assert.match(saveThumb(s, 'House', 'data:text/html,x'), /too large/);
  assert.match(saveThumb(s, 'House', 5), /too large/);
  s.setItem('studbench.thumbs', JSON.stringify({ Bad: 'javascript:alert(1)', House: PNG }));
  assert.deepEqual(readThumbs(s), { House: PNG });
  saveModel(s, 'House', '0 House\n');
  deleteModel(s, 'House');
  assert.deepEqual(readThumbs(s), {});
  deleteModel(s, 'Nothing'); // no thumbnail to touch
});

test('a free name gets a number', () => {
  assert.equal(freeName(['A'], 'B'), 'B');
  assert.equal(freeName(['A', 'A 2'], 'A'), 'A 3');
  assert.equal(freeName(['A'], 'A'), 'A 2');
});

test('a model is renamed with its thumbnail; bad names are refused with a reason', () => {
  const s = fake();
  saveModel(s, 'House', 'ldr 1');
  saveModel(s, 'Tower', 'ldr 2');
  saveThumb(s, 'House', PNG);
  assert.match(renameModel(s, 'Nope', 'X'), /not kept/);
  assert.equal(renameModel(s, 'House', '  '), 'Type a name first.');
  assert.equal(renameModel(s, 'House', 'House'), '');
  assert.match(renameModel(s, 'House', 'Tower'), /called Tower already/);
  assert.equal(renameModel(s, 'House', ' Barn '), '');
  assert.deepEqual(listModels(s), ['Barn', 'Tower']);
  assert.equal(loadModel(s, 'Barn'), 'ldr 1');
  assert.deepEqual(readThumbs(s), { Barn: PNG });
  assert.equal(renameModel(s, 'Tower', 'Castle'), ''); // no thumbnail to move
});

test('a model is copied with its thumbnail under a free name', () => {
  const s = fake();
  saveModel(s, 'House', 'ldr 1');
  saveThumb(s, 'House', PNG);
  assert.deepEqual(duplicateModel(s, 'House'), { name: 'House copy', error: '' });
  assert.deepEqual(duplicateModel(s, 'House'), { name: 'House copy 2', error: '' });
  assert.equal(loadModel(s, 'House copy 2'), 'ldr 1');
  assert.equal(readThumbs(s)['House copy'], PNG);
  saveModel(s, 'Plain', 'x');
  assert.equal(duplicateModel(s, 'Plain').name, 'Plain copy');
  assert.equal(readThumbs(s)['Plain copy'], undefined);
  assert.match(duplicateModel(s, 'Nope').error, /not kept/);
});
