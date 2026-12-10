import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { openLibrary, parseColours } from '../../tools/mcp/library.js';

const DEMO = resolve(import.meta.dirname, '../../tools/demo-library');

test('parseColours reads the !COLOUR lines of LDConfig.ldr', () => {
  assert.deepEqual(parseColours('0 !COLOUR Light_Bluish_Gray CODE 71 VALUE #a0a5a9 EDGE #333333\n0 comment\n'), [{ code: 71, name: 'Light Bluish Gray', rgb: '#A0A5A9' }]);
  assert.deepEqual(parseColours(null), []);
});

test('the size of a part is measured from its geometry, as the editor does', async () => {
  const library = openLibrary(DEMO);
  assert.deepEqual(await library.sizeOf('3001.dat'), { w: 4, d: 2, h: 24 });
  assert.deepEqual(await library.sizeOf('3024.DAT'), { w: 1, d: 1, h: 8 });
  assert.equal(await library.sizeOf('nope.dat'), null);
  assert.equal(await library.hasPart('3001.dat'), true);
  assert.equal(await library.hasPart('nope.dat'), false);
  assert.equal(await library.read('../package.json'), null, 'nothing outside the library is read');
});

test('the index comes from studbench-parts.tsv, the colours from LDConfig.ldr', async () => {
  const library = openLibrary(DEMO);
  const index = await library.index();
  assert.ok(index.some((e) => e.part === '3001.dat' && e.name === 'Brick 2 x 4'));
  assert.equal(await library.index(), index, 'read once');
  const colours = await library.colours();
  assert.ok(colours.some((c) => c.code === 4));
});

test('without an index file the parts folder is read; a library without parts is empty', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sb-lib-'));
  mkdirSync(join(dir, 'parts', 's'), { recursive: true });
  mkdirSync(join(dir, 'p'));
  writeFileSync(join(dir, 'parts', '9999.dat'), '0 Brick 1 x 1 Test\n0 Author: Studbench test\n0 !STUDBENCH FIXTURE\n1 16 0 0 0 1 0 0 0 1 0 0 0 1 s\\9999s01.dat\n2 24 0 0 0 0 x 0\n5 24 0 0 0 0 4 0 1 1 1 2 2 2\n');
  writeFileSync(join(dir, 'parts', 's', '9999s01.dat'), '0 sub\n4 16 -10 0 -10 10 0 -10 10 24 10 -10 24 10\n3 16 -10 -4 -10 10 -4 -10 0 -4 0\n');
  writeFileSync(join(dir, 'parts', '8888.dat'), '0 Broken\n1 16 0 0 0 1 0 0 0 1 0 0 0 1 missing.dat\n');
  writeFileSync(join(dir, 'parts', '7777.dat'), '0 Empty\n0 nothing here\n');
  const library = openLibrary(dir);
  assert.deepEqual((await library.index()).map((e) => e.part).sort(), ['7777.dat', '8888.dat', '9999.dat']);
  assert.deepEqual(await library.sizeOf('9999.dat'), { w: 1, d: 1, h: 24 });
  assert.equal(await library.sizeOf('8888.dat'), null, 'a missing sub-file');
  assert.equal(await library.sizeOf('7777.dat'), null, 'no geometry');
  assert.deepEqual(await library.colours(), []);
  assert.deepEqual(await openLibrary(join(dir, 'none')).index(), []);
});
