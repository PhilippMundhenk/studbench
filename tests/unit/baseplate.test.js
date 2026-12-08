import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT, describe, fromConfig, halfSize, metaLine, normalize, partsOutside, readMeta, studs } from '../../public/js/baseplate.js';
import { currentPlate, insideBaseplate, partBox, setPlate } from '../../public/js/snap.js';
import { parseLdraw, writeLdr, writeMpd } from '../../public/js/ldraw-io.js';

test('sizes are even studs between 8 and 64; colours are LDraw codes (#96)', () => {
  assert.equal(studs(16), 16);
  assert.equal(studs(15), 16);
  assert.equal(studs(2), 8);
  assert.equal(studs(100), 64);
  assert.equal(studs('x', 32), 32);
  assert.deepEqual(normalize({ width: 20, colour: 2 }), { width: 20, depth: 32, colour: 2, none: false });
  assert.deepEqual(normalize({ colour: -1, none: 1 }), { ...DEFAULT, none: true });
  assert.deepEqual(normalize(), DEFAULT);
});

test('the default comes from config.json', () => {
  assert.deepEqual(fromConfig({ baseplate: '48x16', baseplateColour: 2 }), { width: 48, depth: 16, colour: 2, none: false });
  assert.deepEqual(fromConfig({ baseplate: 'none' }), { ...DEFAULT, none: true });
  assert.deepEqual(fromConfig({ baseplate: 'big' }), DEFAULT);
  assert.deepEqual(fromConfig(), DEFAULT);
});

test('the plate is a meta line in the file and comes back; files without it have none', () => {
  assert.equal(metaLine({ width: 16, depth: 24, colour: 2 }), '0 !STUDBENCH BASEPLATE 16 24 2');
  assert.equal(metaLine({ none: true }), '0 !STUDBENCH BASEPLATE NONE 32 32 71');
  assert.deepEqual(readMeta(' 0 !studbench baseplate none 16 24 2 '), { width: 16, depth: 24, colour: 2, none: true });
  assert.equal(readMeta('0 !STUDBENCH STEP 3'), null);
  const parts = [{ part: '3001.dat', colour: 4, position: { x: 0, y: -24, z: 0 }, rotation: 0 }];
  const plate = { width: 16, depth: 16, colour: 2, none: true };
  assert.deepEqual(parseLdraw(writeLdr(parts, { name: 'P', baseplate: plate })).baseplate, plate);
  assert.deepEqual(parseLdraw(writeMpd(parts, { name: 'P', baseplate: plate })).baseplate, plate);
  assert.equal(parseLdraw(writeLdr(parts, { name: 'P' })).baseplate, null);
  assert.doesNotMatch(writeLdr(parts), /BASEPLATE/);
  assert.equal(parseLdraw('').baseplate, null);
});

test('the edge check follows the plate; without one the ground is wide; parts off the plate are found', () => {
  const brick = { w: 2, d: 4, h: 24 };
  const at = (x) => partBox(brick, { x, y: -24, z: 0 }, 0);
  setPlate({ width: 16, depth: 16 });
  assert.deepEqual(currentPlate(), { width: 16, depth: 16, none: false });
  assert.equal(insideBaseplate(at(140)), true);
  assert.equal(insideBaseplate(at(160)), false);
  setPlate({ width: 16, depth: 16, none: true });
  assert.equal(insideBaseplate(at(1000)), true);
  setPlate({ width: 32, depth: 32 });
  assert.deepEqual(halfSize({ width: 16, depth: 32 }), { x: 160, z: 320 });
  const parts = [{ id: 1, position: { x: 0 } }, { id: 2, position: { x: 200 } }, { id: 3, position: { x: 0 }, unknown: true }];
  const boxOf = (p) => (p.unknown ? null : at(p.position.x));
  assert.deepEqual(partsOutside(parts, boxOf, { width: 16, depth: 16 }), [2]);
  assert.deepEqual(partsOutside(parts, boxOf, { width: 16, depth: 16, none: true }), []);
  assert.equal(describe({ width: 16, depth: 8 }), '16 x 8 studs');
  assert.equal(describe({ none: true }), 'no baseplate');
});
