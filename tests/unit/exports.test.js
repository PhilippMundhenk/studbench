import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildPartsExport, idMap } from '../../public/js/exports.js';
import { createIdMap } from '../../public/js/id-map.js';

const DATA = JSON.parse(readFileSync(resolve(import.meta.dirname, '../../public/data/id-map.json'), 'utf8'));
const map = createIdMap(DATA);

test('the model becomes a Rebrickable CSV counted by part and colour', () => {
  const r = buildPartsExport(map, [
    { part: '3001.dat', colour: 4, count: 2 },
    { part: '3023.dat', colour: 71, count: 3 },
    { part: '3001.dat', colour: 4, count: 1 },
  ], 'My house');
  assert.equal(r.csv, 'Part,Color,Quantity\n3001,4,3\n3023,71,3\n');
  assert.equal(r.fileName, 'My-house-parts.csv');
  assert.equal(r.pieces, 6);
  assert.equal(r.kinds, 2);
  assert.deepEqual(r.messages, []);
});

test('parts that cannot be mapped are listed in plain words and not counted', () => {
  const r = buildPartsExport(map, [
    { part: '3001.dat', colour: 4, count: 2 },
    { part: '3020.dat', colour: 16, count: 5 },
    { part: '3003.dat', colour: 99999, count: 1 },
  ], '');
  assert.equal(r.csv, 'Part,Color,Quantity\n3001,4,2\n');
  assert.equal(r.pieces, 2);
  assert.equal(r.fileName, 'model-parts.csv');
  assert.equal(r.messages.length, 2);
  assert.match(r.messages[0], /Part 3020: 5 pieces still use LDraw colour 16/);
  assert.match(r.messages[1], /Part 3003: 1 piece in LDraw colour 99999/);
});

test('the table is loaded once and a failed load can be tried again', async () => {
  let calls = 0;
  const fail = async () => { calls += 1; return { ok: false, status: 500 }; };
  await assert.rejects(idMap(fail), /could not be loaded \(500\)/);
  const good = async () => { calls += 1; return { ok: true, json: async () => DATA }; };
  const a = await idMap(good);
  const b = await idMap(fail);
  assert.equal(a, b);
  assert.equal(calls, 2);
  assert.equal(a.rebrickableColor(4), 4);
});
