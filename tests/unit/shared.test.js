import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createShared, mapProfiles, rekeyProfiles, stemFor } from '../../public/js/shared.js';
import { createFakeServer } from '../helpers/fake-shared.js';

function memory(initial = {}) {
  const data = new Map(Object.entries(initial));
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k), data };
}
const noTimer = { setTimer: () => 1, clearTimer: () => {} };
function make(server, raw = memory(), extra = {}) {
  const notes = [];
  const statuses = [];
  const shared = createShared({ fetchFn: server.fetch, raw, session: memory(), label: 'tablet', onNotice: (t) => notes.push(t), onStatus: (t) => statuses.push(t), ...noTimer, ...extra });
  return { shared, raw, notes, statuses };
}
const models = (raw, key = 'studbench.models') => JSON.parse(raw.getItem(key) ?? '{}');

test('stemFor makes safe, unique file names', () => {
  assert.equal(stemFor('Red house'), 'Red-house');
  assert.equal(stemFor('Château ☺'), 'Chateau');
  assert.equal(stemFor('☺☺'), 'model');
  assert.equal(stemFor('Red house', ['red-house', 'Red-house-2']), 'Red-house-3');
  assert.ok(stemFor('x'.repeat(100)).length <= 50);
});

test('mapProfiles matches by name and gives clashing ids a new one', () => {
  const server = [{ id: 'main', name: 'Grown-ups', kids: false }, { id: 'p1', name: 'Mia', kids: true }];
  const local = { active: 'p1', list: [{ id: 'main', name: 'Grown-ups', kids: false }, { id: 'p1', name: 'Ben', kids: true }, { id: 'p2', name: 'mia', kids: true }, { id: 'p3', name: 'Zoe', kids: true }] };
  const { state, idMap, list } = mapProfiles(local, server);
  assert.deepEqual(idMap, { p1: 'p2', p2: 'p1' });
  assert.equal(state.active, 'p2');
  assert.deepEqual(list.map((p) => `${p.id}:${p.name}`), ['main:Grown-ups', 'p1:Mia', 'p2:Ben', 'p3:Zoe']);
  const fresh = mapProfiles({ active: 'main', list: [] }, []);
  assert.deepEqual(fresh.list, []);
  assert.equal(fresh.state.active, 'main');
  const added = mapProfiles({ active: 'main', list: [{ id: 'main', name: 'Grown-ups', kids: false }] }, []);
  assert.deepEqual(added.list.map((p) => p.id), ['main']);
  const same = mapProfiles({ active: 'p1', list: [{ id: 'p1', name: 'Mia', kids: true }] }, server);
  assert.deepEqual(same.idMap, {});
});

test('rekeyProfiles moves the keys of swapped profiles without losing any', () => {
  const raw = memory({ 'studbench.profile.p1.models': 'one', 'studbench.profile.p2.models': 'two', 'studbench.profile.p2.current': 'cur' });
  rekeyProfiles(raw, { p1: 'p2', p2: 'p1' });
  assert.equal(raw.getItem('studbench.profile.p2.models'), 'one');
  assert.equal(raw.getItem('studbench.profile.p1.models'), 'two');
  assert.equal(raw.getItem('studbench.profile.p1.current'), 'cur');
  assert.equal(raw.getItem('studbench.profile.p2.current'), null);
});

test('start: a static host or a missing folder means off, an unreachable server means offline', async () => {
  const { shared: plain } = make({ fetch: async () => ({ status: 404, ok: false, json: async () => { throw new Error('html'); } }) });
  assert.equal(await plain.start(), false);
  assert.equal(plain.state, 'off');
  const down = createFakeServer({ profiles: null });
  down.down = true;
  const { shared, statuses } = make(down);
  assert.equal(await shared.start(), true);
  assert.equal(shared.state, 'offline');
  assert.match(statuses.at(-1), /cannot be reached/);
  const { shared: ok, statuses: s2 } = make(createFakeServer());
  await ok.start();
  assert.equal(ok.state, 'on');
  assert.match(s2.at(-1), /shared folder/);
  assert.equal(ok.owner.length > 8, true);
});

test('first use moves the browser models into the folder; nothing is lost', async () => {
  const server = createFakeServer();
  const raw = memory({ 'studbench.models': JSON.stringify({ 'Red house': '0 red\n', 'Boat': '0 boat\n' }), 'studbench.thumbs': JSON.stringify({ Boat: 'data:image/png;base64,AAAA' }) });
  const { shared } = make(server, raw);
  await shared.start();
  assert.equal(await shared.syncProfile('main'), true);
  const stored = server.models.main;
  assert.deepEqual(Object.values(stored).map((m) => m.name).sort(), ['Boat', 'Red house']);
  assert.equal(stored.Boat.thumb, 'data:image/png;base64,AAAA');
  assert.deepEqual(Object.keys(stored).sort(), ['Boat', 'Red-house']);
  assert.deepEqual(models(raw), { 'Red house': '0 red\n', Boat: '0 boat\n' });
});

test('another device sees the models; changes and removals travel; same name keeps both', async () => {
  const server = createFakeServer({ models: { main: { house: { name: 'House', ldr: '0 server\n', thumb: 'data:image/png;base64,BBBB', rev: 3 } } } });
  const raw = memory({ 'studbench.models': JSON.stringify({ House: '0 mine\n' }) });
  const { shared } = make(server, raw);
  await shared.start();
  await shared.syncProfile('main');
  assert.deepEqual(models(raw), { House: '0 server\n', 'House (from this browser)': '0 mine\n' });
  assert.equal(models(raw, 'studbench.thumbs').House, 'data:image/png;base64,BBBB');
  assert.equal(Object.values(server.models.main).length, 2);
  // a newer version on the server comes in
  server.models.main.house = { ...server.models.main.house, ldr: '0 newer\n', rev: 4, thumb: null };
  await shared.syncProfile('main');
  assert.equal(models(raw).House, '0 newer\n');
  assert.equal(models(raw, 'studbench.thumbs').House, undefined);
  // removed on another device
  delete server.models.main.house;
  await shared.syncProfile('main');
  assert.deepEqual(Object.keys(models(raw)), ['House (from this browser)']);
});

test('the same model on both sides is recorded without a copy', async () => {
  const server = createFakeServer({ models: { main: { house: { name: 'House', ldr: '0 same\n', rev: 1 } } } });
  const raw = memory({ 'studbench.models': JSON.stringify({ House: '0 same\n' }) });
  const { shared } = make(server, raw);
  await shared.start();
  await shared.syncProfile('main');
  assert.deepEqual(Object.keys(models(raw)), ['House']);
  assert.deepEqual(server.calls.filter((c) => c.startsWith('POST put')), []);
});

test('wrap queues puts, deletes and thumbnails, and sends them', async () => {
  const server = createFakeServer();
  const { shared, raw } = make(server);
  await shared.start();
  const storage = shared.wrap(raw, () => 'main');
  storage.setItem('studbench.models', JSON.stringify({ A: '0 a\n' }));
  await shared.flush();
  assert.equal(server.models.main.A.ldr, '0 a\n');
  storage.setItem('studbench.thumbs', JSON.stringify({ A: 'data:image/png;base64,CCCC' }));
  await shared.flush();
  assert.equal(server.models.main.A.thumb, 'data:image/png;base64,CCCC');
  assert.equal(storage.getItem('studbench.models').includes('"A"'), true);
  storage.setItem('studbench.author', 'x'); // other keys are not shared
  storage.setItem('studbench.models', JSON.stringify({}));
  await shared.flush();
  assert.deepEqual(server.models.main, {});
  storage.removeItem('studbench.thumbs');
  assert.equal(raw.getItem('studbench.thumbs'), null);
  const { shared: off, raw: raw2 } = make(createFakeServer());
  off.wrap(raw2, () => 'main').setItem('studbench.models', '{"A":"x"}');
  assert.equal(raw2.getItem('studbench.shared.outbox'), null);
});

test('offline: changes wait in the outbox and go out when the folder is back', async () => {
  const server = createFakeServer();
  const { shared, raw } = make(server);
  await shared.start();
  server.down = true;
  const storage = shared.wrap(raw, () => 'main');
  storage.setItem('studbench.models', JSON.stringify({ A: '0 a\n' }));
  assert.equal(await shared.flush(), false);
  assert.equal(shared.state, 'offline');
  assert.equal(JSON.parse(raw.getItem('studbench.shared.outbox')).main.A, 'put');
  server.down = false;
  assert.equal(await shared.syncProfile('main'), true);
  assert.equal(shared.state, 'on');
  assert.equal(server.models.main.A.name, 'A');
  assert.deepEqual(JSON.parse(raw.getItem('studbench.shared.outbox')).main, {});
  server.down = true;
  assert.equal(await shared.syncProfile('main'), false);
});

test('a model locked by another device: the save is kept as a copy, a delete is refused with a notice', async () => {
  const server = createFakeServer({ models: { main: { house: { name: 'House', ldr: '0 server\n', rev: 1 }, gone: { name: 'Gone', ldr: '0\n', rev: 1 } } } });
  server.locks['main/house'] = { owner: 'someone-else-1', label: 'phone', time: 1000 };
  server.locks['main/gone'] = { owner: 'someone-else-1', label: 'phone', time: 1000 };
  const { shared, raw, notes } = make(server);
  await shared.start();
  await shared.syncProfile('main');
  const storage = shared.wrap(raw, () => 'main');
  storage.setItem('studbench.models', JSON.stringify({ House: '0 edited\n', 'House (this device)': '0 old\n', Gone: '0\n' }));
  await shared.flush();
  assert.ok(notes.some((n) => /House is being edited on another device, so your version was kept as House \(this device 2\)/.test(n)));
  assert.equal(server.models.main.house.ldr, '0 server\n');
  assert.deepEqual(Object.keys(models(raw)).sort(), ['Gone', 'House (this device 2)', 'House (this device)']);
  assert.equal(server.models.main['House-this-device-2'].ldr, '0 edited\n');
  storage.setItem('studbench.models', JSON.stringify({ 'House (this device 2)': '0 edited\n', 'House (this device)': '0 old\n' }));
  await shared.flush();
  assert.match(notes.at(-1), /Gone was not removed/);
});

test('a stem that the folder gives to another name is replaced', async () => {
  const server = createFakeServer({ models: { main: { 'a-b': { name: 'A B', ldr: '0\n', rev: 1 } } } });
  const { shared, raw } = make(server);
  await shared.start();
  shared.wrap(raw, () => 'main').setItem('studbench.models', JSON.stringify({ 'a b': '0 x\n' }));
  await shared.flush();
  assert.equal(server.models.main['a-b-2'].name, 'a b');
});

test('a refused model is not sent again; a server error stays queued', async () => {
  const server = createFakeServer();
  const { shared, raw, notes } = make(server);
  await shared.start();
  const storage = shared.wrap(raw, () => 'main');
  const original = server.handle;
  server.handle = (m, u, b) => (new URL(u, 'http://x/').searchParams.get('op') === 'put' ? { status: 400, ok: false, data: { message: 'bad model' } } : original(m, u, b));
  storage.setItem('studbench.models', JSON.stringify({ A: 'x' }));
  assert.equal(await shared.flush(), true);
  assert.equal(notes.at(-1), 'bad model');
  server.handle = (m, u, b) => (new URL(u, 'http://x/').searchParams.get('op') === 'put' ? { status: 507, ok: false, data: {} } : original(m, u, b));
  storage.setItem('studbench.models', JSON.stringify({ A: 'x', B: 'y' }));
  assert.equal(await shared.flush(), false);
  assert.ok(JSON.parse(raw.getItem('studbench.shared.outbox')).main.B);
});

test('locks: taken, refused for another owner, kept alive, released', async () => {
  const server = createFakeServer({ models: { main: { house: { name: 'House', ldr: '0\n', rev: 1 } } } });
  const timers = [];
  const a = make(server, memory(), { setTimer: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimer: () => {} });
  const b = make(server);
  await a.shared.start();
  await b.shared.start();
  await a.shared.syncProfile('main');
  await b.shared.syncProfile('main');
  assert.deepEqual(await a.shared.lock('main', 'House'), { refused: false });
  assert.equal(timers.at(-1).ms, 40000);
  const refused = await b.shared.lock('main', 'House');
  assert.equal(refused.refused, true);
  assert.equal(refused.label, 'tablet');
  await timers.at(-1).fn();
  assert.deepEqual(await a.shared.lock('main', 'House'), { refused: false }); // same model again
  assert.deepEqual(await a.shared.lock('main', 'Other'), { refused: false }); // moves the lock
  assert.equal(server.locks['main/house'], undefined);
  await a.shared.unlock({ keepalive: true });
  await a.shared.unlock();
  assert.deepEqual(await b.shared.lock('main', 'House'), { refused: false });
  server.down = true;
  await b.shared.unlock();
  server.down = false;
  const off = make(createFakeServer({}), memory());
  assert.deepEqual(await off.shared.lock('main', 'X'), { refused: false }); // not started: state off
  server.down = true;
  assert.deepEqual(await a.shared.lock('main', 'House'), { refused: false }); // unreachable: no lock, no error
  assert.equal(await a.shared.syncProfile('main'), false);
});

test('reconcileProfiles shares the profile list and rekeys local models', async () => {
  const server = createFakeServer({ profiles: [{ id: 'main', name: 'Grown-ups', kids: false }, { id: 'p1', name: 'Mia', kids: true }] });
  const raw = memory({ 'studbench.profile.p1.models': '{"Ben house":"x"}' });
  const { shared } = make(server, raw);
  let local = { active: 'p1', list: [{ id: 'main', name: 'Grown-ups', kids: false }, { id: 'p1', name: 'Ben', kids: true }] };
  const merged = await shared.reconcileProfiles(() => local, (s) => { local = s; });
  assert.equal(merged.active, 'p2');
  assert.equal(raw.getItem('studbench.profile.p2.models'), '{"Ben house":"x"}');
  assert.deepEqual(server.profiles.map((p) => p.name), ['Grown-ups', 'Mia', 'Ben']);
  server.down = true;
  assert.equal(await shared.reconcileProfiles(() => local, () => {}), local);
  assert.equal(shared.state, 'offline');
  server.down = false;
  await shared.pushProfiles([{ id: 'main', name: 'Grown-ups', kids: false }]);
  assert.equal(server.profiles.length, 1);
  server.down = true;
  await shared.pushProfiles([]);
  const { shared: fresh } = make(createFakeServer());
  const same = { active: 'main', list: [{ id: 'main', name: 'Grown-ups', kids: false }] };
  assert.deepEqual((await fresh.reconcileProfiles(() => same, () => {})).list, same.list);
  const { shared: plain } = make({ fetch: async () => ({ status: 404, ok: false, json: async () => { throw new Error('x'); } }) });
  assert.equal(await plain.reconcileProfiles(() => same, () => {}), same);
});

test('profile changes carry the grown-ups\' PIN, and a refusal is said in plain words', async () => {
  const server = createFakeServer({ pin: '4711', profiles: [{ id: 'main', name: 'Grown-ups', kids: false }, { id: 'p1', name: 'Mia', kids: true }] });
  let typed = '';
  const { shared, notes } = make(server, memory(), { pinHeader: () => typed });
  await shared.start();
  const kidsOff = [{ id: 'main', name: 'Grown-ups', kids: false }, { id: 'p1', name: 'Mia', kids: false }];
  await shared.pushProfiles(kidsOff);
  assert.match(notes.at(-1), /needs the grown-ups' PIN/);
  assert.equal(server.profiles[1].kids, true);
  typed = '4711';
  await shared.pushProfiles(kidsOff);
  assert.equal(server.profiles[1].kids, false);
  typed = '';
  await shared.pushProfiles([...kidsOff, { id: 'p2', name: 'Ben', kids: true }]); // adding a kids profile is free
  assert.equal(server.profiles.length, 3);
  await shared.pushProfiles([...kidsOff, { id: 'p2', name: 'Ben', kids: true }, { id: 'p3', name: 'X', kids: false }]); // an adult one is not
  assert.equal(server.profiles.length, 3);
  await shared.pushProfiles([kidsOff[0]]); // nor is removing
  assert.equal(server.profiles.length, 3);
  const broken = createFakeServer();
  const other = make(broken);
  await other.shared.start();
  broken.handle = () => ({ status: 500, ok: false, data: null });
  await other.shared.pushProfiles(kidsOff);
  assert.match(other.notes.at(-1), /could not be saved/);
});
