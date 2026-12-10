import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmdirSync, utimesSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WorkspaceError, checkName, openWorkspace } from '../../tools/mcp/workspace.js';

const fresh = () => mkdtempSync(join(tmpdir(), 'sb-ws-'));

test('checkName takes the names the browser and the script accept', () => {
  assert.equal(checkName('  Red   house '), 'Red house');
  assert.throws(() => checkName(''), WorkspaceError);
  assert.throws(() => checkName(null), /needs a name/);
  assert.throws(() => checkName('x'.repeat(61)), /longer than 60/);
  assert.throws(() => checkName('a\u0007b'), /control characters/);
});

test('a model is written as the api/models script writes it: .mpd, index.json with rev', async () => {
  const dir = fresh();
  const ws = openWorkspace(dir, { now: () => 1234 });
  assert.deepEqual(await ws.list('main'), []);
  assert.deepEqual(await ws.write('main', 'Red house', '0 a\n'), { name: 'Red house', stem: 'Red-house', rev: 1 });
  assert.deepEqual(await ws.write('main', 'Red house', '0 b\n'), { name: 'Red house', stem: 'Red-house', rev: 2 });
  assert.deepEqual((await ws.write('main', 'Red-house', '0 c\n')).stem, 'Red-house-2', 'another name with the same stem gets its own file');
  assert.equal(readFileSync(join(dir, 'main', 'Red-house.mpd'), 'utf8'), '0 b\n');
  const index = JSON.parse(readFileSync(join(dir, 'main', 'index.json'), 'utf8'));
  assert.deepEqual(index.models.find((m) => m.stem === 'Red-house'), { stem: 'Red-house', name: 'Red house', rev: 2, updated: 1234, size: 4 });
  assert.deepEqual((await ws.list('main')).map((m) => m.name), ['Red house', 'Red-house']);
  assert.equal((await ws.read('main', 'Red house')).ldr, '0 b\n');
  assert.equal((await ws.read('main', 'Red-house-2')).name, 'Red-house', 'found by stem too');
  assert.equal(await ws.read('main', 'Nothing'), null);
  assert.ok(!existsSync(join(dir, 'main', '.mutex')), 'the mutex is let go');
});

test('profile names cannot leave the folder; a missing file reads as no model', async () => {
  const dir = fresh();
  const ws = openWorkspace(dir);
  for (const bad of ['..', '../x', 'a/b', '', 'x'.repeat(33), 3]) await assert.rejects(ws.list(bad), /not a profile name/);
  mkdirSync(join(dir, 'p1'));
  writeFileSync(join(dir, 'p1', 'index.json'), JSON.stringify({ models: [{ stem: 'gone', name: 'Gone', rev: 1 }, { stem: '../evil', name: 'Evil' }, null] }));
  assert.equal(await ws.read('p1', 'Gone'), null);
  assert.deepEqual((await ws.list('p1')).map((m) => m.name), ['Gone']);
  writeFileSync(join(dir, 'p2.json'), '');
  mkdirSync(join(dir, 'p2'));
  writeFileSync(join(dir, 'p2', 'index.json'), '{"models": 5}');
  assert.deepEqual(await ws.list('p2'), []);
  writeFileSync(join(dir, 'p2', 'index.json'), 'not json');
  assert.deepEqual(await ws.list('p2'), []);
  await ws.write('p2', 'New', 'x');
  assert.equal((await ws.list('p2'))[0].rev, 1);
});

test('profiles come from profiles.json, else from the folders', async () => {
  const dir = fresh();
  const ws = openWorkspace(dir);
  assert.deepEqual(await openWorkspace(join(dir, 'none')).profiles(), []);
  mkdirSync(join(dir, 'main'));
  mkdirSync(join(dir, 'p1'));
  mkdirSync(join(dir, '.hidden'));
  assert.deepEqual(await ws.profiles(), [{ id: 'main', name: 'main', kids: false }, { id: 'p1', name: 'p1', kids: false }]);
  writeFileSync(join(dir, 'profiles.json'), JSON.stringify({ profiles: [{ id: 'main', name: 'Family', kids: false }, { id: 'p1', kids: true }, { id: '../x' }, null] }));
  assert.deepEqual(await ws.profiles(), [{ id: 'main', name: 'Family', kids: false }, { id: 'p1', name: 'p1', kids: true }]);
});

test('the profile mutex is waited for, and a stale one is taken over', async () => {
  const dir = fresh();
  const ws = openWorkspace(dir, { wait: 1 });
  mkdirSync(join(dir, 'main', '.mutex'), { recursive: true });
  const old = new Date(Date.now() - 60000);
  utimesSync(join(dir, 'main', '.mutex'), old, old);
  assert.equal((await ws.write('main', 'A', 'x')).rev, 1, 'stale: taken over');
  mkdirSync(join(dir, 'main', '.mutex'));
  await assert.rejects(ws.write('main', 'A', 'y'), /busy/);
  const later = openWorkspace(dir, { wait: 5 });
  const writing = later.write('main', 'B', 'y');
  setTimeout(() => rmdirSync(join(dir, 'main', '.mutex')), 30);
  assert.equal((await writing).rev, 1, 'written once the other let go');
});

test('a profile keeps at most 200 models; exports go into exports/', async () => {
  const dir = fresh();
  const ws = openWorkspace(dir);
  mkdirSync(join(dir, 'main'));
  writeFileSync(join(dir, 'main', 'index.json'), JSON.stringify({ models: Array.from({ length: 200 }, (_, i) => ({ stem: `m${i}`, name: `M ${i}`, rev: 1 })) }));
  await assert.rejects(ws.write('main', 'One more', 'x'), /at most 200/);
  assert.equal((await ws.write('main', 'M 3', 'x')).rev, 2, 'an existing one may still change');
  const file = await ws.writeExport('main', 'M-3.csv', 'a,b\n');
  assert.equal(readFileSync(file, 'utf8'), 'a,b\n');
  assert.ok(file.startsWith(join(dir, 'main', 'exports')));
  await assert.rejects(ws.writeExport('main', '../x.csv', 'x'), /not a file name/);
});
