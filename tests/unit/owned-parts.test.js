import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseOwnedParts, ownedByPart, ownedByPartColor, usedVsOwned, isOwned } from '../../public/js/owned-parts.js';

const csv = 'Part,Color,Quantity\n3001,4,10\n"3001",1,5\n3023,0,2\n';
const xml = `<?xml version="1.0" encoding="UTF-8"?>
<INVENTORY>
  <ITEM><ITEMTYPE>P</ITEMTYPE><ITEMID>3001</ITEMID><COLOR>5</COLOR><MINQTY>7</MINQTY></ITEM>
  <ITEM><ITEMTYPE>S</ITEMTYPE><ITEMID>10270-1</ITEMID><MINQTY>1</MINQTY></ITEM>
  <ITEM><ITEMTYPE>P</ITEMTYPE><ITEMID>3023</ITEMID><QTY>3</QTY><REMARKS>Rebrickable colour 99 (Odd &amp; Rare)</REMARKS></ITEM>
</INVENTORY>`;

test('parses a Rebrickable CSV with quotes, BOM and spare column', () => {
  const rows = parseOwnedParts('﻿Part,Color,Quantity,Is Spare\r\n"a,b",1,2,True\r\n3001,4,3,False\r\n\r\n');
  assert.deepEqual(rows, [
    { part: 'a,b', color: '1', quantity: 2, spare: true },
    { part: '3001', color: '4', quantity: 3, spare: false },
  ]);
  assert.equal(parseOwnedParts('part,color,quantity\n"x""y",1,1')[0].part, 'x"y');
});

test('parses BrickLink XML: parts only, MINQTY or QTY, colour names', () => {
  assert.deepEqual(parseOwnedParts(xml), [
    { part: '3001', color: 'Red', quantity: 7, spare: false },
    { part: '3023', color: '', quantity: 3, spare: false },
  ]);
});

test('refuses broken files with a reason', () => {
  assert.throws(() => parseOwnedParts('Name,Qty\na,1'), /Rebrickable CSV/);
  assert.throws(() => parseOwnedParts('Part,Color,Quantity\n3001,4,x'), /Line 2/);
  assert.throws(() => parseOwnedParts('Part,Color,Quantity\n'), /No parts/);
  assert.throws(() => parseOwnedParts('<!DOCTYPE x [<!ENTITY a "b">]><INVENTORY/>'), /DOCTYPE/);
  assert.throws(() => parseOwnedParts('<INVENTORY><ITEM><ITEMTYPE>P</ITEMTYPE><ITEMID>1</ITEMID></ITEM></INVENTORY>'), /Item 1/);
  assert.throws(() => parseOwnedParts('<INVENTORY><ITEM><ITEMTYPE>S</ITEMTYPE></ITEM></INVENTORY>'), /No parts/);
  assert.throws(() => parseOwnedParts(''), /Rebrickable CSV/);
});

test('refuses more than 10000 lines', () => {
  const big = 'Part,Color,Quantity\n' + '1,1,1\n'.repeat(10001);
  assert.throws(() => parseOwnedParts(big), /Too many/);
});

test('counts per part and per part and colour', () => {
  const rows = parseOwnedParts(csv);
  assert.deepEqual([...ownedByPart(rows)], [['3001', 15], ['3023', 2]]);
  assert.equal(ownedByPartColor(rows).get('3001|4'), 10);
});

test('used vs. owned lists missing parts and sorts numerically', () => {
  const owned = ownedByPart(parseOwnedParts(csv));
  const res = usedVsOwned(owned, [
    { part: '3023', count: 5 }, { part: '3001', count: 4 }, { part: '3001', count: 2 }, { part: '99', count: 1 },
  ]);
  assert.deepEqual(res, [
    { part: '99', used: 1, owned: 0, missing: 1 },
    { part: '3001', used: 6, owned: 15, missing: 0 },
    { part: '3023', used: 5, owned: 2, missing: 3 },
  ]);
  assert.equal(isOwned(owned, '3001'), true);
  assert.equal(isOwned(owned, '1'), false);
});
