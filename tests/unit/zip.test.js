import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readZipIndex, readEntry, readText, ZipError } from '../../public/js/zip.js';
import { makeZip, libraryZip } from '../helpers/zip.js';

const blob = (buffer) => new Blob([buffer]);

test('reads the directory and unpacks stored and deflated entries', async () => {
  const zip = blob(makeZip([
    { name: 'dir/', data: '', method: 0 },
    { name: 'dir/a.txt', data: 'stored text', method: 0 },
    { name: 'b.dat', data: '0 deflated '.repeat(50) },
  ]));
  const index = await readZipIndex(zip);
  assert.deepEqual([...index.keys()], ['dir/a.txt', 'b.dat']);
  assert.equal(index.get('b.dat').size, 550);
  assert.equal(await readText(zip, index.get('dir/a.txt')), 'stored text');
  assert.equal(await readText(zip, index.get('b.dat')), '0 deflated '.repeat(50));
});

test('the fixture library zip lists its parts under ldraw/', async () => {
  const index = await readZipIndex(blob(libraryZip()));
  assert.ok(index.has('ldraw/LDConfig.ldr'));
  assert.ok(index.has('ldraw/parts/3001.dat'));
  assert.ok(index.has('ldraw/p/stud.dat'));
});

test('a file that is not a ZIP is refused', async () => {
  await assert.rejects(readZipIndex(blob(Buffer.from('hello'))), { name: 'Error', message: 'This is not a ZIP file.' });
  await assert.rejects(readZipIndex(blob(Buffer.alloc(0))), ZipError);
});

test('a cut-off ZIP says to download it again', async () => {
  const full = makeZip([{ name: 'a.txt', data: 'x'.repeat(100) }]);
  // keep the end record but drop the start, so the directory offset points past the data
  const cut = Buffer.concat([full.subarray(0, 10), full.subarray(full.length - 22)]);
  await assert.rejects(readZipIndex(blob(cut)), /cut off/);
});

test('a damaged directory, ZIP64 and damaged entries are reported', async () => {
  const good = makeZip([{ name: 'a.txt', data: 'abc', method: 0 }]);
  const end = good.length - 22;
  const directory = good.readUInt32LE(end + 16);

  const badDir = Buffer.from(good);
  badDir.writeUInt32LE(0x12345678, directory);
  await assert.rejects(readZipIndex(blob(badDir)), /damaged/);

  const zip64 = Buffer.from(good);
  zip64.writeUInt16LE(0xffff, end + 10);
  await assert.rejects(readZipIndex(blob(zip64)), /ZIP64/);

  const entry = (await readZipIndex(blob(good))).get('a.txt');
  const badLocal = Buffer.from(good);
  badLocal.writeUInt32LE(0, 0);
  await assert.rejects(readEntry(blob(badLocal), entry), /a\.txt is damaged/);
  await assert.rejects(readEntry(blob(good), { ...entry, method: 12 }), /method 12/);
  await assert.rejects(readEntry(blob(good), { ...entry, method: 8 }), /could not be unpacked/);
});
