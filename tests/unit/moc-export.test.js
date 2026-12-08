import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aggregateParts, mocPartsCsv, mocFileName } from '../../public/js/moc-export.js';

test('aggregates equal part and colour, sorts numerically, drops empty lines', () => {
  const rows = aggregateParts([
    { part: '3023', color: 4, count: 2 }, { part: '3001', color: '4', count: 1 }, { part: '3001', color: 4, count: 2 },
    { part: '99', color: 1, count: 1 }, { part: '', color: 1, count: 1 }, { part: '1', color: '', count: 1 },
    { part: '2', color: 1, count: 0 }, { part: '3', color: 1, count: 'x' }, { part: '3001', color: 0, count: 1.9 },
  ]);
  assert.deepEqual(rows, [
    { part: '99', color: '1', quantity: 1 },
    { part: '3001', color: '0', quantity: 1 },
    { part: '3001', color: '4', quantity: 3 },
    { part: '3023', color: '4', quantity: 2 },
  ]);
  assert.deepEqual(aggregateParts(undefined), []);
});

test('writes the Rebrickable CSV Studstash imports, with quoting', () => {
  assert.equal(mocPartsCsv([{ part: '3001', color: 4, count: 2 }, { part: 'a,"b"', color: 1, count: 1 }]),
    'Part,Color,Quantity\n3001,4,2\n"a,""b""",1,1\n');
  assert.equal(mocPartsCsv([]), 'Part,Color,Quantity\n');
});

test('file name is safe', () => {
  assert.equal(mocFileName('My House / v2'), 'My-House-v2-parts.csv');
  assert.equal(mocFileName('   '), 'model-parts.csv');
  assert.equal(mocFileName(null), 'model-parts.csv');
});
