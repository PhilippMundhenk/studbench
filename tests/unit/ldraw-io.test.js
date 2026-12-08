import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatNumber, groupFileNames, ldrFileName, parseLdraw, partLines, turnsOf, writeLdr, writeMpd } from '../../public/js/ldraw-io.js';
import { Model, rotationMatrix } from '../../public/js/model.js';

const sample = () => {
  const m = new Model();
  m.add({ part: '3001.dat', colour: 4, position: { x: 10, y: -24, z: 0 } });
  m.add({ part: '3023.dat', colour: 71, position: { x: -30, y: -8, z: 20 }, rotation: 1 });
  m.add({ part: '3020.dat', colour: 1, position: { x: 0.5, y: 0, z: -40 }, rotation: 2 });
  m.add({ part: '3003.dat', colour: 14, position: { x: 0, y: -48, z: 0 }, rotation: 3 });
  return m.parts;
};
const strip = (parts) => parts.map((p) => ({ ...p, id: undefined }));

test('numbers have no trailing zeros and no minus zero', () => {
  assert.equal(formatNumber(20), '20');
  assert.equal(formatNumber(-0), '0');
  assert.equal(formatNumber(0.12345678), '0.1235');
  assert.equal(formatNumber(-0.00001), '0');
});

test('file names are made safe', () => {
  assert.equal(ldrFileName('Red house!'), 'Red-house.ldr');
  assert.equal(ldrFileName('', 'mpd'), 'model.mpd');
  assert.equal(ldrFileName('../x'), 'x.ldr');
});

test('an .ldr has the header, colours and matrices LDraw programs expect', () => {
  const text = writeLdr(sample(), { name: 'Test house', author: 'Tester' });
  const lines = text.split('\n');
  assert.equal(lines[0], '0 Test house');
  assert.equal(lines[1], '0 Name: Test-house.ldr');
  assert.equal(lines[2], '0 Author: Tester');
  assert.ok(text.endsWith('\n'));
  assert.ok(lines.includes('1 4 10 -24 0 1 0 0 0 1 0 0 0 1 3001.dat'));
  assert.ok(lines.includes('1 71 -30 -8 20 0 0 1 0 1 0 -1 0 0 3023.dat'));
  assert.ok(lines.includes('1 1 0.5 0 -40 -1 0 0 0 1 0 0 0 -1 3020.dat'));
  assert.equal(partLines(sample()).length, 4);
});

test('blank name and author get defaults; control characters cannot break a line', () => {
  const text = writeLdr([], { name: 'a\nb', author: '' });
  assert.match(text, /^0 a b\n0 Name: a-b\.ldr\n0 Author: Unknown\n/);
  assert.match(writeLdr([]), /^0 Untitled model\n/);
});

test('an .ldr round-trips', () => {
  const back = parseLdraw(writeLdr(sample(), { name: 'Test house', author: 'Tester' }));
  assert.deepEqual(strip(back.parts), strip(sample()));
  assert.equal(back.name, 'Test house');
  assert.equal(back.author, 'Tester');
  assert.deepEqual(back.skipped, []);
});

test('an .mpd round-trips', () => {
  const text = writeMpd(sample(), { name: 'Test house', author: 'Tester' });
  assert.match(text, /^0 FILE Test-house\.ldr\n/);
  assert.match(text, /0 NOFILE\n$/);
  const back = parseLdraw(text);
  assert.deepEqual(strip(back.parts), strip(sample()));
  assert.equal(back.name, 'Test house');
  assert.equal(back.submodels, 0);
});

test('files of other editors are read: CRLF, BOM, comments, meta lines, upper case, backslash', () => {
  const text = '﻿0 Model from elsewhere\r\n0 Name: x.ldr\r\n0 Author: A. Builder\r\n0 !LDRAW_ORG Model\r\n0 BFC CERTIFY CCW\r\n'
    + '0 // note\r\n0 STEP\r\n1 16 0 -24 0 1 0 0 0 1 0 0 0 1 3001.DAT\r\n0 ROTSTEP 0 0 0 ABS\r\n2 24 0 0 0 1 1 1\r\n\r\n'
    + '1 4  20  -8 40 0 0 -1 0 1 0 1 0 0   3023.dat\r\n';
  const back = parseLdraw(text);
  assert.equal(back.name, 'Model from elsewhere');
  assert.equal(back.author, 'A. Builder');
  assert.equal(back.parts.length, 2);
  assert.deepEqual(back.parts[0], { part: '3001.dat', colour: 16, position: { x: 0, y: -24, z: 0 }, rotation: 0, step: 1 });
  assert.equal(back.parts[1].rotation, 3);
  assert.equal(back.parts[1].step, 2); // after the ROTSTEP
  assert.deepEqual(back.skipped, []);
});

test('a bare name and a matrix with rounding noise are accepted', () => {
  const back = parseLdraw('0 Name: bare.ldr\n1 4 0 0 0 1 0 6.1e-17 0 1 0 -6.1e-17 0 1 3001\n');
  assert.equal(back.name, 'bare');
  assert.equal(back.parts[0].part, '3001.dat');
  assert.equal(back.parts[0].rotation, 0);
});

test('what cannot be placed is reported with a reason', () => {
  const back = parseLdraw([
    '0 Odd',
    '1 4 0 0 0 1 0 0 0 1 0 0 0 1 s\\3001s01.dat',
    '1 4 0 0 0 1 0 0 0 1 0 0 0 1 other.ldr',
    '1 4 0 0 0 1 0 0 0 0 1 0 -1 0 3001.dat',
    '1 0x2FF0000 0 0 0 1 0 0 0 1 0 0 0 1 3001.dat',
    '1 4 0 0 0 1 0 0 0 1',
    '1 4 0 0 x 1 0 0 0 1 0 0 0 1 3001.dat',
    '1 4 0 0 0 1 0 0 0 1 0 0 0 1 3001.dat',
  ].join('\n'));
  assert.equal(back.parts.length, 1);
  assert.equal(back.skipped.length, 6);
  assert.deepEqual(back.skipped.map((s) => s.line), [2, 3, 4, 5, 6, 7]);
  assert.match(back.skipped[0].reason, /sub-part/);
  assert.match(back.skipped[1].reason, /not in this file/);
  assert.match(back.skipped[2].reason, /90 degree/);
  assert.match(back.skipped[3].reason, /direct colour/);
  assert.match(back.skipped[4].reason, /not a valid part line/);
});

test('sub-models of an .mpd are flattened with their position, turn and colour', () => {
  const back = parseLdraw([
    '0 FILE main.ldr',
    '0 Tower',
    '1 4 100 0 0 0 0 1 0 1 0 -1 0 0 wing.ldr',
    '1 15 0 -24 0 1 0 0 0 1 0 0 0 1 3001.dat',
    '0 FILE wing.ldr',
    '1 16 20 -8 0 1 0 0 0 1 0 0 0 1 3023.dat',
    '1 1 0 0 0 1 0 0 0 1 0 0 0 1 3020.dat',
  ].join('\n'));
  assert.equal(back.name, 'Tower');
  assert.equal(back.submodels, 1);
  assert.equal(back.parts.length, 3);
  const [a, b, c] = back.parts;
  assert.deepEqual(a, { part: '3023.dat', colour: 4, position: { x: 100, y: -8, z: -20 }, rotation: 1, group: 'wing' });
  assert.deepEqual(b, { part: '3020.dat', colour: 1, position: { x: 100, y: 0, z: 0 }, rotation: 1, group: 'wing' });
  assert.equal(c.colour, 15);
});

test('a sub-model that contains itself is reported, not followed forever', () => {
  const back = parseLdraw('0 FILE a.ldr\n1 4 0 0 0 1 0 0 0 1 0 0 0 1 b.ldr\n0 FILE b.ldr\n1 4 0 0 0 1 0 0 0 1 0 0 0 1 a.ldr\n');
  assert.equal(back.parts.length, 0);
  assert.equal(back.skipped.length, 1);
  assert.match(back.skipped[0].reason, /contains itself/);
});

test('a very deep chain of sub-models stops at the limit', () => {
  const files = [];
  for (let i = 0; i < 30; i += 1) files.push(`0 FILE f${i}.ldr\n1 4 0 0 0 1 0 0 0 1 0 0 0 1 f${i + 1}.ldr`);
  files.push('0 FILE f30.ldr\n1 4 0 0 0 1 0 0 0 1 0 0 0 1 3001.dat');
  const back = parseLdraw(files.join('\n'));
  assert.equal(back.parts.length, 0);
  assert.match(back.skipped[0].reason, /contains itself/);
});

test('empty and odd input gives an empty model', () => {
  assert.deepEqual(parseLdraw('').parts, []);
  assert.deepEqual(parseLdraw(undefined).parts, []);
  assert.equal(parseLdraw('0 Only a title').parts.length, 0);
  assert.equal(parseLdraw('0 FILE a.mpd\n0 NOFILE\n1 4 0 0 0 1 0 0 0 1 0 0 0 1 3001.dat').parts.length, 0);
});

test('turns are recognised for the four rotations only', () => {
  for (let t = 0; t < 4; t += 1) assert.equal(turnsOf(rotationMatrix(t)), t);
  assert.equal(turnsOf([1, 0, 0, 0, -1, 0, 0, 0, 1]), -1);
});

test('groups are written as submodels of an .mpd and read back as groups (#38)', () => {
  const model = new Model();
  model.add({ part: '3001', colour: 4, position: { x: 0, y: -24, z: 0 } });
  model.add({ part: '3003', colour: 1, position: { x: 60, y: -24, z: 0 }, rotation: 1, group: 'Wing' });
  model.add({ part: '3023', colour: 1, position: { x: 60, y: -32, z: 0 }, group: 'Wing' });
  model.add({ part: '3020', colour: 15, position: { x: -60, y: -8, z: 20 }, group: 'House' });
  const text = writeMpd(model.parts, { name: 'Wing', author: 'A' });
  assert.match(text, /^0 FILE Wing\.ldr\n/);
  assert.match(text, /\n1 16 0 0 0 1 0 0 0 1 0 0 0 1 Wing-2\.ldr\n/);
  assert.match(text, /\n0 FILE Wing-2\.ldr\n0 Wing\n0 Name: Wing-2\.ldr\n/);
  assert.match(text, /\n0 FILE House\.ldr\n0 House\n/);
  const back = parseLdraw(text);
  assert.equal(back.submodels, 2);
  assert.deepEqual(back.parts.map((p) => [p.part, p.group ?? null, p.position.x, p.rotation]).sort(), [
    ['3001.dat', null, 0, 0], ['3003.dat', 'Wing', 60, 1], ['3020.dat', 'House', -60, 0], ['3023.dat', 'Wing', 60, 0],
  ].sort());
  // a model without groups is written as before
  assert.doesNotMatch(writeMpd([model.parts[0]], { name: 'x' }), /1 16 /);
});

test('a submodel used twice becomes two groups; nested submodels belong to the outer one', () => {
  const back = parseLdraw([
    '0 FILE main.ldr',
    '1 16 0 0 0 1 0 0 0 1 0 0 0 1 wheel.ldr',
    '1 16 100 0 0 1 0 0 0 1 0 0 0 1 wheel.ldr',
    '0 FILE wheel.ldr',
    '0 Wheel',
    '1 4 0 -8 0 1 0 0 0 1 0 0 0 1 3023.dat',
    '1 16 0 0 0 1 0 0 0 1 0 0 0 1 hub.ldr',
    '0 FILE hub.ldr',
    '1 1 0 0 0 1 0 0 0 1 0 0 0 1 3020.dat',
  ].join('\n'));
  assert.deepEqual(back.parts.map((p) => p.group), ['Wheel', 'Wheel', 'Wheel 2', 'Wheel 2']);
});

test('group file names are unique and never the main file', () => {
  const names = groupFileNames(['Main', 'a b', 'a-b', ''], 'Main.ldr');
  assert.deepEqual([...names.values()], ['Main-2.ldr', 'a-b.ldr', 'a-b-2.ldr', 'model.ldr']);
});

test('steps are written as 0 STEP and read back (#44)', () => {
  const model = new Model();
  model.add({ part: '3001', colour: 4, position: { x: 0, y: -24, z: 0 }, step: 2 });
  model.add({ part: '3003', colour: 1, position: { x: 60, y: -24, z: 0 }, step: 1 });
  model.add({ part: '3023', colour: 1, position: { x: 60, y: -32, z: 0 } }); // no step: after the others
  const text = writeLdr(model.parts, { name: 'Steps' });
  const body = text.split('\n').filter((l) => /^(1 |0 STEP)/.test(l));
  assert.deepEqual(body.map((l) => l.split(' ').pop()), ['3003.dat', 'STEP', '3001.dat', 'STEP', '3023.dat']);
  assert.doesNotMatch(text, /STUDBENCH/);
  const back = parseLdraw(text);
  assert.deepEqual(back.parts.map((p) => [p.part, p.step]), [['3003.dat', 1], ['3001.dat', 2], ['3023.dat', 3]]);
  // a model without steps has no STEP lines
  assert.doesNotMatch(writeLdr(sample()), /STEP/);
});

test('an .mpd keeps the steps of groups in their place in the whole model (#44)', () => {
  const model = new Model();
  model.add({ part: '3001', colour: 4, position: { x: 0, y: -24, z: 0 }, step: 1 });
  model.add({ part: '3003', colour: 1, position: { x: 60, y: -24, z: 0 }, group: 'Wing', step: 2 });
  model.add({ part: '3023', colour: 1, position: { x: 60, y: -32, z: 0 }, step: 3 });
  model.add({ part: '3020', colour: 2, position: { x: 60, y: -40, z: 0 }, group: 'Wing', step: 4 });
  const text = writeMpd(model.parts, { name: 'Plane' });
  assert.match(text, /0 !STUDBENCH STEP 1\n1 4 /);
  assert.match(text, /\n0 STEP\n0 !STUDBENCH STEP 4\n1 2 /);
  const back = parseLdraw(text);
  assert.deepEqual(back.parts.map((p) => [p.part, p.group ?? null, p.step]).sort(), [
    ['3001.dat', null, 1], ['3003.dat', 'Wing', 2], ['3020.dat', 'Wing', 4], ['3023.dat', null, 3],
  ]);
});

test('a file with one step gives parts without step numbers; trailing STEP lines do not count', () => {
  const back = parseLdraw('0 A\n1 4 0 0 0 1 0 0 0 1 0 0 0 1 3001.dat\n1 4 40 0 0 1 0 0 0 1 0 0 0 1 3001.dat\n0 STEP\n');
  assert.deepEqual(back.parts.map((p) => p.step), [undefined, undefined]);
});
