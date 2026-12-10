import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BRICKLINK_COLOURS, FORMATS, bricklinkXml, partsCsv, textExport } from '../../tools/mcp/exports.js';
import { parseLdraw } from '../../public/js/ldraw-io.js';

const at = (x) => ({ x, y: -24, z: 0 });
const parts = [
  { id: 1, part: '3001.dat', colour: 4, position: at(0), rotation: 0 },
  { id: 2, part: '3001.dat', colour: 4, position: at(80), rotation: 0 },
  { id: 3, part: '3003.dat', colour: 1, position: at(160), rotation: 1, group: 'Roof' },
  { id: 4, part: '3024.dat', colour: 300, position: at(200), rotation: 0 },
];

test('the parts list uses LDraw numbers and colour codes, never a mapping table', () => {
  assert.equal(partsCsv(parts), 'Part,Colour,Colour name,Quantity\n3001,4,Red,2\n3003,1,Blue,1\n3024,300,,1\n');
  assert.equal(partsCsv([]), 'Part,Colour,Colour name,Quantity\n');
  assert.equal(partsCsv([{ part: 'a,b.dat', colour: 4, position: at(0), rotation: 0 }]), 'Part,Colour,Colour name,Quantity\n"a,b",4,Red,1\n');
});

test('the BrickLink wanted list names the colours it cannot map', () => {
  const { text, notes } = bricklinkXml(parts);
  assert.match(text, /^<INVENTORY>\n {2}<ITEM>\n {4}<ITEMTYPE>P<\/ITEMTYPE>\n {4}<ITEMID>3001<\/ITEMID>\n {4}<COLOR>5<\/COLOR>\n {4}<MINQTY>2<\/MINQTY>/);
  assert.match(text, /<ITEMID>3003<\/ITEMID>\n {4}<COLOR>7<\/COLOR>/);
  assert.deepEqual(notes, ['1 x 3024 in LDraw colour 300: no BrickLink colour known, left out']);
  assert.equal(bricklinkXml([]).text, '<INVENTORY>\n</INVENTORY>\n');
  assert.equal(bricklinkXml([{ part: 'a<b.dat', colour: 0, position: at(0), rotation: 0 }]).text.includes('a&lt;b'), true);
  assert.equal(Object.keys(BRICKLINK_COLOURS).length, 12);
});

test('textExport writes LDraw files the app reads back, and says what an .ldr loses', () => {
  const ldr = textExport('ldr', { name: 'Red house', author: 'AI', parts, baseplate: { width: 16, depth: 16, colour: 71, none: false } });
  assert.equal(ldr.fileName, 'Red-house.ldr');
  assert.equal(parseLdraw(ldr.text).parts.length, 4);
  assert.equal(parseLdraw(ldr.text).baseplate.width, 16);
  assert.deepEqual(ldr.notes, ['An .ldr has no groups or embedded files; use mpd to keep them.']);
  assert.deepEqual(textExport('ldr', { name: 'x', parts: parts.slice(0, 1) }).notes, []);
  const mpd = textExport('mpd', { name: 'Red house', parts });
  assert.equal(mpd.fileName, 'Red-house.mpd');
  assert.equal(parseLdraw(mpd.text).parts.find((p) => p.part === '3003.dat').group, 'Roof');
  assert.equal(textExport('csv', { name: '', parts }).fileName, 'model-parts.csv');
  const xml = textExport('bricklink', { name: 'Red house', parts });
  assert.equal(xml.fileName, 'Red-house-bricklink.xml');
  assert.equal(xml.notes.length, 1);
  assert.deepEqual(Object.keys(FORMATS), ['ldr', 'mpd', 'csv', 'bricklink', 'pdf']);
});
