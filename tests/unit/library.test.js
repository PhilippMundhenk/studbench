import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LIBRARY, LibraryError, candidates, resolvePart, serverSource, zipSource } from '../../public/js/library.js';
import { FIXTURE_LIBRARY, libraryZip, makeZip } from '../helpers/zip.js';

// a fetch that serves the fixture library under lib/
function fixtureFetch(calls = []) {
  return async (url) => {
    calls.push(url);
    if (url.startsWith('lib/boom')) return { ok: false, status: 500 };
    try {
      const text = readFileSync(join(FIXTURE_LIBRARY, url.slice('lib/'.length)), 'utf8');
      return { ok: true, status: 200, text: async () => text };
    } catch {
      return { ok: false, status: 404 };
    }
  };
}

test('the library is credited with its licence', () => {
  assert.equal(LIBRARY.licence, 'CC BY 4.0');
  assert.match(LIBRARY.licenceUrl, /creativecommons\.org\/licenses\/by\/4\.0/);
});

test('the server source reads files, says null for missing ones and explains other errors', async () => {
  const calls = [];
  const source = serverSource('lib', fixtureFetch(calls));
  assert.equal(source.kind, 'server');
  assert.match(await source.read('parts/3001.dat'), /Brick {2}2 x {2}4/);
  assert.equal(await source.read('parts/9999.dat'), null);
  await assert.rejects(source.read('boom'), (err) => err instanceof LibraryError && /answered 500/.test(err.message));
  assert.equal(calls[0], 'lib/parts/3001.dat');
});

test('the server source uses the global fetch by default', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: false, status: 404 });
  try {
    assert.equal(await serverSource('ldraw/').read('LDConfig.ldr'), null);
  } finally {
    globalThis.fetch = original;
  }
});

test('the zip source finds files without ldraw/ and without regard to case', async () => {
  const source = await zipSource(new Blob([libraryZip()]));
  assert.equal(source.kind, 'zip');
  assert.equal(source.parts, 6); // the fixture library: 3001, 3003, 3020, 3023, 3673, 3700
  assert.match(await source.read('ldconfig.ldr'), /!COLOUR/);
  assert.match(await source.read('PARTS/3023.DAT'), /Plate/);
  assert.equal(await source.read('parts/9999.dat'), null);
});

test('a zip that is not the parts library is refused with what to do', async () => {
  const other = new Blob([makeZip([{ name: 'readme.txt', data: 'hi' }])]);
  await assert.rejects(zipSource(other), (err) => err instanceof LibraryError && /complete\.zip/.test(err.message));
  const noParts = new Blob([makeZip([{ name: 'ldraw/LDConfig.ldr', data: '0' }])]);
  await assert.rejects(zipSource(noParts), LibraryError);
});

test('sub-files are looked for in parts/, p/, models/, as is, then in lower case', () => {
  assert.deepEqual(candidates('S\\X.dat'), [
    'parts/S/X.dat', 'p/S/X.dat', 'models/S/X.dat', 'S/X.dat',
    'parts/s/x.dat', 'p/s/x.dat', 'models/s/x.dat', 's/x.dat',
  ]);
  assert.equal(candidates('stud.dat').length, 4);
});

test('resolvePart finds parts and primitives, or says the part is missing', async () => {
  const source = serverSource('lib/', fixtureFetch());
  assert.match(await resolvePart(source, '3001.dat'), /Name: 3001\.dat/);
  assert.match(await resolvePart(source, 'STUD.DAT'), /Name: stud\.dat/);
  await assert.rejects(resolvePart(source, '9999.dat'), /Part 9999\.dat is not in the parts library/);
});
