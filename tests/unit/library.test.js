import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readdirSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { LIBRARY, LibraryError, candidates, findPart, resolvePart, serverSource, typedByFolder, zipSource } from '../../public/js/library.js';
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
  // per part file "CC BY 2.0 and CC BY 4.0" or CC BY 4.0 alone (CAreadme.txt, read 2026-12-10; #149)
  assert.equal(LIBRARY.licence, 'CC BY 2.0 and CC BY 4.0');
  assert.deepEqual(LIBRARY.licences.map((l) => l.url), ['https://creativecommons.org/licenses/by/2.0/', 'https://creativecommons.org/licenses/by/4.0/']);
  assert.match(LIBRARY.readme, /library\.ldraw\.org\/library\/official\/CAreadme\.txt$/);
  assert.deepEqual(LIBRARY.texts, ['CAreadme.txt', 'CAlicense.txt', 'CAlicense4.txt']);
});

const walk = (dir) => readdirSync(dir).flatMap((name) => (statSync(join(dir, name)).isDirectory() ? walk(join(dir, name)) : [join(dir, name)]));

test('the hand-made libraries do not pose as LDraw.org files: no !LDRAW_ORG line, a marker of our own (#149)', () => {
  for (const root of [FIXTURE_LIBRARY, resolve(import.meta.dirname, '../../tools/demo-library')]) {
    const files = walk(root);
    assert.ok(files.length > 5);
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      assert.doesNotMatch(text, /!LDRAW_ORG/, file);
      if (file.endsWith('.dat')) {
        assert.match(text, /^0 !STUDBENCH FIXTURE /m, file);
        assert.match(text, /^0 Author: Studbench (test|demo) fixture$/m, file);
      }
    }
  }
  // the licence texts a served library must carry have stand-ins in the test library
  for (const name of LIBRARY.texts) assert.match(readFileSync(join(FIXTURE_LIBRARY, name), 'utf8'), /Test fixture/);
});

test('a file without a type line is what its folder says; a file that names its type is left alone', async () => {
  const source = serverSource('lib/', fixtureFetch());
  const part = await findPart(source, '3001.dat');
  assert.equal(part.path, 'parts/3001.dat');
  assert.deepEqual(typedByFolder(part.path, part.text).split('\n').slice(0, 2), ['0 Brick  2 x  4', '0 !LDRAW_ORG Unofficial_Part']);
  assert.equal(typedByFolder(part.path, part.text).split('\n').length, part.text.split('\n').length + 1);
  const stud = await findPart(source, 'stud.dat');
  assert.equal(stud.path, 'p/stud.dat');
  assert.match(typedByFolder(stud.path, stud.text), /\n0 !LDRAW_ORG Unofficial_Primitive\n/);
  assert.equal(typedByFolder('PARTS\\S\\3001s01.dat', '0 ~Sub-part\r\n4 16 0 0 0 1 0 0 1 0 1 0 0 1\r\n'), '0 ~Sub-part\n0 !LDRAW_ORG Subpart\r\n4 16 0 0 0 1 0 0 1 0 1 0 0 1\r\n');
  assert.equal(typedByFolder('parts/x.dat', '0 One line'), '0 One line\n0 !LDRAW_ORG Unofficial_Part\n');
  const official = '0 Brick\n0 Name: 1.dat\n0 !LDRAW_ORG Part UPDATE 2004-03\n';
  assert.equal(typedByFolder('parts/1.dat', official), official);
  assert.equal(typedByFolder('models/car.ldr', '0 Car\n'), '0 Car\n');
  await assert.rejects(findPart(source, '9999.dat'), LibraryError);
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
  assert.equal(source.parts, readdirSync(join(FIXTURE_LIBRARY, 'parts')).filter((f) => f.endsWith('.dat')).length); // every part of the fixture library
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
