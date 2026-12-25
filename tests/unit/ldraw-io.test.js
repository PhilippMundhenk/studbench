import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatNumber, groupFileNames, historyLine, isChanged, ldrFileName, parseLdraw, partLines, rebase, signature, turnsOf, writeLdr, writeMpd } from '../../public/js/ldraw-io.js';
import { metaLine } from '../../public/js/baseplate.js';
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
  const text = '﻿0 Model from elsewhere\r\n0 Name: x.ldr\r\n0 Author: A. Builder\r\n0 !THEME Town\r\n0 BFC CERTIFY CCW\r\n'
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
    '1 4 0 0 0 0.866 0 0.5 0 1 0 -0.5 0 0.866 3001.dat', // 30 degrees: no quarter turn (#164 keeps every quarter turn)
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

// ---- other people's models: the header, the licence and the embedded files stay (#149) ----
// hand-written files; the names in them are made up

const GARAGE_HEADER = [
  '0 Garage',
  '0 Name: garage.ldr',
  '0 Author: Ann Builder [annb]',
  '0 !LICENSE Licensed under CC BY 4.0 : see CAreadme.txt',
  '0 !KEYWORDS hand-written, test model',
  '0 !HISTORY 2024-05-01 [annb] First version',
  '0 // a remark of the author',
];
const GARAGE = [
  ...GARAGE_HEADER,
  '',
  '1 4 0 -24 0 1 0 0 0 1 0 0 0 1 3001.dat',
  '0 // the door',
  '1 1 40 -8 0 1 0 0 0 1 0 0 0 1 3023.dat',
  '',
].join('\r\n');

const CUSTOM = [
  '0 FILE custom.dat',
  '0 Custom tile (an embedded part, hand-written)',
  '0 Name: custom.dat',
  '0 Author: Cleo Part',
  '0 !LICENSE Licensed under CC BY 4.0 : see CAreadme.txt',
  '0 BFC CERTIFY CCW',
  '',
  '4 16 -10 0 -10 10 0 -10 10 0 10 -10 0 10',
  '0 NOFILE',
];
const WHEEL_HEADER = [
  '0 FILE wheel.ldr',
  '0 Wheel',
  '0 Name: wheel.ldr',
  '0 Author: Bob Maker',
  '0 !LICENSE Licensed under CC BY 4.0 : see CAreadme.txt',
];
const CAR_HEADER = [
  '0 FILE main.ldr',
  '0 Car',
  '0 Name: main.ldr',
  '0 Author: Ann Builder',
  '0 !LICENSE Licensed under CC BY 2.0 and CC BY 4.0 : see CAreadme.txt',
];
const CAR = [
  ...CAR_HEADER,
  '',
  '1 4 0 -24 0 1 0 0 0 1 0 0 0 1 3001.dat',
  '1 16 0 0 0 1 0 0 0 1 0 0 0 1 wheel.ldr',
  '1 16 0 -32 0 1 0 0 0 1 0 0 0 1 custom.dat',
  '0 NOFILE',
  ...WHEEL_HEADER,
  '',
  '1 0 100 -8 0 1 0 0 0 1 0 0 0 1 3023.dat',
  '0 NOFILE',
  ...CUSTOM,
  '',
].join('\n');

/** Opens a text the way the page does: the parts go through a Model. */
function open(text) {
  const read = parseLdraw(text);
  const model = new Model();
  for (const p of read.parts) model.add(p);
  return { read, model, origin: rebase(read.origin, model.parts, { name: read.name, baseplate: read.baseplate }) };
}
const BRICK = { part: '3003.dat', colour: 14, position: { x: 80, y: -24, z: 0 } };

test('parseLdraw says what the file was: header, author, licence, history, embedded files', () => {
  const { origin } = parseLdraw(GARAGE);
  assert.equal(origin.text, GARAGE);
  assert.equal(origin.mpd, false);
  assert.deepEqual(origin.header, GARAGE_HEADER);
  assert.equal(origin.author, 'Ann Builder [annb]');
  assert.equal(origin.licence, 'Licensed under CC BY 4.0 : see CAreadme.txt');
  assert.equal(origin.history, true);
  assert.equal(origin.own, false);
  assert.deepEqual(origin.blocks, []);

  const car = parseLdraw(CAR).origin;
  assert.equal(car.mpd, true);
  assert.equal(car.name, 'main.ldr');
  assert.deepEqual(car.header, CAR_HEADER.slice(1));
  assert.equal(car.licence, 'Licensed under CC BY 2.0 and CC BY 4.0 : see CAreadme.txt');
  assert.equal(car.history, false);
  assert.deepEqual(car.blocks.map((b) => [b.name, b.model]), [['wheel.ldr', true], ['custom.dat', false]]);
  assert.deepEqual(car.blocks[1].lines, CUSTOM.slice(1));
  assert.equal(car.groups.get('Wheel'), 'wheel.ldr');

  // a model made here says so, and has neither a licence nor a history of its own
  const own = parseLdraw(writeLdr(sample(), { name: 'Test house', author: 'Tester' })).origin;
  assert.deepEqual([own.own, own.licence, own.history, own.author], [true, '', false, 'Tester']);
  assert.equal(parseLdraw('').origin, null);
  // blank lines before the model, no title, no author
  const bare = parseLdraw('\n\n0 Name: bare.ldr\n1 4 0 0 0 1 0 0 0 1 0 0 0 1 3001.dat\n').origin;
  assert.deepEqual([bare.mpd, bare.title, bare.author, bare.licence], [false, -1, '', '']);
  assert.deepEqual(bare.header, ['0 Name: bare.ldr']);
});

test('an opened model that was not changed is saved exactly as it was read', () => {
  const garage = open(GARAGE);
  assert.equal(isChanged(garage.origin, garage.model.parts, { name: 'Garage' }), false);
  assert.equal(writeLdr(garage.model.parts, { name: 'Garage', author: 'Me', origin: garage.origin }), GARAGE);
  const car = open(CAR);
  assert.equal(writeMpd(car.model.parts, { name: 'Car', author: 'Me', origin: car.origin }), CAR);
  // also straight from parseLdraw, without rebase (the MCP server's path)
  const read = parseLdraw(GARAGE);
  assert.equal(writeLdr(read.parts, { name: read.name, origin: read.origin }), GARAGE);
});

test('a changed .ldr keeps every header line and gets one dated !HISTORY line', () => {
  const { model, origin } = open(GARAGE);
  model.add(BRICK);
  assert.equal(isChanged(origin, model.parts, { name: 'Garage' }), true);
  const text = writeLdr(model.parts, { name: 'Garage', author: 'Me', origin, today: '2026-12-10' });
  assert.deepEqual(text.split('\n'), [
    ...GARAGE_HEADER.slice(0, 6),
    '0 !HISTORY 2026-12-10 {Me} Modified with Studbench',
    '0 // a remark of the author',
    '',
    '1 4 0 -24 0 1 0 0 0 1 0 0 0 1 3001.dat',
    '1 1 40 -8 0 1 0 0 0 1 0 0 0 1 3023.dat',
    '1 14 80 -24 0 1 0 0 0 1 0 0 0 1 3003.dat',
    '',
  ]);

  // read again: still Ann's model under her licence; unchanged it is written as it is
  const again = open(text);
  assert.equal(again.origin.author, 'Ann Builder [annb]');
  assert.equal(again.origin.licence, 'Licensed under CC BY 4.0 : see CAreadme.txt');
  assert.equal(again.origin.own, false);
  assert.deepEqual([origin.modified, again.origin.modified], [false, true]);
  assert.equal(writeLdr(again.model.parts, { name: 'Garage', author: 'Me', origin: again.origin, today: '2026-12-10' }), text);
  // another change on the same day: no second line; on another day: one more, after the last
  again.model.add({ ...BRICK, position: { x: 120, y: -24, z: 0 } });
  const sameDay = writeLdr(again.model.parts, { name: 'Garage', author: 'Me', origin: again.origin, today: '2026-12-10' });
  assert.equal(sameDay.split('\n').filter((l) => l.includes('!HISTORY')).length, 2);
  const nextDay = writeLdr(again.model.parts, { name: 'Garage', author: 'Me', origin: again.origin, today: '2026-12-11' }).split('\n');
  assert.deepEqual(nextDay.slice(5, 9), [
    '0 !HISTORY 2024-05-01 [annb] First version',
    '0 !HISTORY 2026-12-10 {Me} Modified with Studbench',
    '0 !HISTORY 2026-12-11 {Me} Modified with Studbench',
    '0 // a remark of the author',
  ]);
  // taking the change back makes it the model that was read
  const { model: undone, origin: first } = open(GARAGE);
  const added = undone.add(BRICK);
  undone.remove(added.id);
  assert.equal(writeLdr(undone.parts, { name: 'Garage', origin: first }), GARAGE);
});

test('the history line: today by default, the author field, never a broken line', () => {
  const { model, origin } = open(GARAGE);
  model.add(BRICK);
  assert.match(writeLdr(model.parts, { name: 'Garage', origin }), /\n0 !HISTORY \d{4}-\d\d-\d\d \{Studbench user\} Modified with Studbench\n/);
  assert.equal(historyLine('2026-12-10', ' {A}\n{B} '), '0 !HISTORY 2026-12-10 {A B} Modified with Studbench');
  assert.equal(historyLine('2026-12-10', null), '0 !HISTORY 2026-12-10 {Studbench user} Modified with Studbench');
});

test('a new name changes the title line only; a file without a title gets one', () => {
  const { model, origin } = open(GARAGE);
  const lines = writeLdr(model.parts, { name: 'My  garage', author: 'Me', origin, today: '2026-12-10' }).split('\n');
  assert.equal(lines[0], '0 My garage');
  assert.deepEqual(lines.slice(1, 6), GARAGE_HEADER.slice(1, 6));
  assert.equal(lines[6], '0 !HISTORY 2026-12-10 {Me} Modified with Studbench');
  // no name typed: the title stays
  assert.equal(writeLdr(model.parts, { name: '', origin, today: '2026-12-10' }).split('\n')[0], '0 Garage');

  const bare = open('0 Name: bare.ldr\n1 4 0 0 0 1 0 0 0 1 0 0 0 1 3001.dat\n');
  assert.equal(bare.read.name, 'bare');
  assert.deepEqual(writeLdr(bare.model.parts, { name: 'Shed', origin: bare.origin, today: '2026-12-10' }).split('\n').slice(0, 3),
    ['0 Shed', '0 Name: bare.ldr', '0 !HISTORY 2026-12-10 {Studbench user} Modified with Studbench']);
});

test('a changed .mpd keeps the headers of its files and its embedded files unaltered', () => {
  const { model, origin } = open(CAR);
  assert.deepEqual(model.parts.map((p) => [p.part, p.group ?? null]), [['3001.dat', null], ['3023.dat', 'Wheel']]);
  model.add(BRICK);
  model.add({ part: '3020.dat', colour: 2, position: { x: 0, y: -32, z: 0 }, group: 'Roof' });
  const text = writeMpd(model.parts, { name: 'Car', author: 'Me', origin, today: '2026-12-10' });
  assert.deepEqual(text.split('\n'), [
    ...CAR_HEADER,
    '0 !HISTORY 2026-12-10 {Me} Modified with Studbench',
    '',
    '1 4 0 -24 0 1 0 0 0 1 0 0 0 1 3001.dat',
    '1 14 80 -24 0 1 0 0 0 1 0 0 0 1 3003.dat',
    '1 16 0 0 0 1 0 0 0 1 0 0 0 1 wheel.ldr',
    '1 16 0 0 0 1 0 0 0 1 0 0 0 1 Roof.ldr',
    '0 NOFILE',
    ...WHEEL_HEADER, // the submodel a group came from: its own header, its parts as they are now
    '',
    '1 0 100 -8 0 1 0 0 0 1 0 0 0 1 3023.dat',
    '0 NOFILE',
    ...CUSTOM, // an embedded part: line for line
    '0 FILE Roof.ldr', // a group made here: a header of ours
    '0 Roof',
    '0 Name: Roof.ldr',
    '0 Author: Me',
    '',
    '1 2 0 -32 0 1 0 0 0 1 0 0 0 1 3020.dat',
    '0 NOFILE',
    '',
  ]);
  // it reads back with the same parts and groups, and is then written as it is
  const again = open(text);
  const placed = (parts) => parts.map((p) => [p.part, p.colour, p.group ?? '', p.position.x, p.position.y, p.position.z].join(' ')).sort();
  assert.deepEqual(placed(again.model.parts), placed(model.parts));
  assert.equal(writeMpd(again.model.parts, { name: 'Car', author: 'Me', origin: again.origin }), text);
});

test('a group that no longer belongs to a submodel gets a file of its own; the submodel stays as it was', () => {
  const { model, origin } = open(CAR);
  const wheel = model.parts.find((p) => p.group === 'Wheel');
  model.update(wheel.id, { group: 'wheel' }); // renamed: no longer the submodel "Wheel"
  const lines = writeMpd(model.parts, { name: 'Car', author: 'Me', origin, today: '2026-12-10' }).split('\n');
  assert.ok(lines.includes('1 16 0 0 0 1 0 0 0 1 0 0 0 1 wheel-2.ldr'));
  assert.ok(lines.includes('0 FILE wheel-2.ldr'));
  const at = lines.indexOf('0 FILE wheel.ldr');
  assert.deepEqual(lines.slice(at, at + 8), [...WHEEL_HEADER, '', '1 0 100 -8 0 1 0 0 0 1 0 0 0 1 3023.dat', '0 NOFILE']);
  assert.deepEqual(groupFileNames(['a'], 'main.ldr', ['A.ldr']).get('a'), 'a-2.ldr');
});

test('another container: an .mpd saved as .ldr keeps the main header and says it was modified; an .ldr with groups becomes an .mpd', () => {
  const car = open(CAR);
  assert.deepEqual(writeLdr(car.model.parts, { name: 'Car', author: 'Me', origin: car.origin, today: '2026-12-10' }).split('\n'), [
    ...CAR_HEADER.slice(1),
    '0 !HISTORY 2026-12-10 {Me} Modified with Studbench',
    '',
    '1 4 0 -24 0 1 0 0 0 1 0 0 0 1 3001.dat',
    '1 0 100 -8 0 1 0 0 0 1 0 0 0 1 3023.dat',
    '',
  ]);
  const garage = open(GARAGE);
  garage.model.add({ ...BRICK, group: 'Roof' });
  const lines = writeMpd(garage.model.parts, { name: 'Garage', author: 'Me', origin: garage.origin, today: '2026-12-10' }).split('\n');
  assert.deepEqual(lines.slice(0, 8), ['0 FILE Garage.ldr', ...GARAGE_HEADER.slice(0, 6), '0 !HISTORY 2026-12-10 {Me} Modified with Studbench']);
  assert.ok(lines.includes('0 FILE Roof.ldr'));
  assert.equal(lines.at(-2), '0 NOFILE');
});

test('the baseplate line is ours: written once, and a new plate is a change', () => {
  const plate = { width: 16, depth: 16, colour: 71, none: false };
  const text = [...GARAGE_HEADER, metaLine(plate), '', '1 4 0 -24 0 1 0 0 0 1 0 0 0 1 3001.dat', ''].join('\n');
  const { read, model, origin } = open(text);
  assert.deepEqual(origin.header, GARAGE_HEADER);
  assert.equal(writeLdr(model.parts, { name: 'Garage', baseplate: read.baseplate, origin }), text);
  const other = { ...read.baseplate, width: 32 };
  assert.equal(signature(model.parts, other) === signature(model.parts, read.baseplate), false);
  const lines = writeLdr(model.parts, { name: 'Garage', baseplate: other, origin, today: '2026-12-10' }).split('\n');
  assert.deepEqual(lines.filter((l) => l.includes('BASEPLATE')), [metaLine(other)]);
  assert.equal(lines.indexOf(metaLine(other)), GARAGE_HEADER.length + 1);
});
