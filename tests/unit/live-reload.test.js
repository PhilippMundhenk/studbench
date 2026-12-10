import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AI_KIDS_KEY, createLiveReload, liveAllowed, readAiKids, sameParts, writeAiKids } from '../../public/js/live-reload.js';

function memory(initial = {}) {
  const data = new Map(Object.entries(initial));
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k), data };
}
const p = (x, extra = {}) => ({ part: '3001.dat', colour: 4, position: { x, y: -24, z: 0 }, rotation: 0, ...extra });

test('the grown-ups rule: kids profiles live-load only when allowed', () => {
  assert.equal(liveAllowed({ enabled: true, kids: false, aiKids: false }), true);
  assert.equal(liveAllowed({ enabled: true, kids: true, aiKids: false }), false);
  assert.equal(liveAllowed({ enabled: true, kids: true, aiKids: true }), true);
  assert.equal(liveAllowed({ enabled: false, kids: false, aiKids: true }), false);
});

test('the browser may override ai.kids from config.json', () => {
  const s = memory();
  assert.equal(readAiKids(s), false);
  assert.equal(readAiKids(s, true), true);
  assert.equal(writeAiKids(s, false), true);
  assert.equal(readAiKids(s, true), false);
  writeAiKids(s, true);
  assert.equal(s.data.get(AI_KIDS_KEY), 'true');
  assert.equal(readAiKids(s, false), true);
  assert.equal(writeAiKids({ setItem() { throw new Error('full'); } }, true), false);
});

test('sameParts ignores ids and order', () => {
  assert.equal(sameParts([{ id: 1, ...p(0) }, { id: 2, ...p(80) }], [p(80), p(0)]), true);
  assert.equal(sameParts([p(0)], [p(0, { colour: 1 })]), false);
  assert.equal(sameParts([p(0)], [p(0), p(80)]), false);
  assert.equal(sameParts([p(0, { group: 'G', step: 2 })], [p(0, { group: 'G', step: 2 })]), true);
});

function setup({ rev = 2, seen = 1, kept = 'old', edited = false, allowed = true, state = 'on', after = 'new', listing } = {}) {
  const storage = memory({ 'studbench.models': JSON.stringify({ House: kept }) });
  const calls = [];
  const shared = {
    state,
    listing: listing ?? (async (profile) => { calls.push(`list ${profile}`); return [{ name: 'House', stem: 'House', rev }]; }),
    seenRev: () => seen,
    async syncProfile(profile) {
      calls.push(`sync ${profile}`);
      if (after !== null) storage.setItem('studbench.models', JSON.stringify({ House: after }));
    },
  };
  const notices = [];
  let timer = null;
  const live = createLiveReload({
    shared, storage, profile: () => 'main', openName: () => 'House',
    edited: () => edited,
    reopen: async (ldr, name) => calls.push(`reopen ${name} ${ldr}`),
    allowed: () => allowed,
    notice: (text) => notices.push(text),
    seconds: 2,
    setTimer: (fn, ms) => { timer = { fn, ms }; return 7; },
    clearTimer: () => { timer = null; },
  });
  return { live, calls, notices, storage, timer: () => timer };
}

test('a newer version of the open model is pulled and shown', async () => {
  const s = setup();
  assert.equal(await s.live.check(), 'reloaded');
  assert.deepEqual(s.calls, ['list main', 'sync main', 'reopen House new']);
});

test('nothing happens when it is the same version, not allowed, or not shared', async () => {
  assert.equal(await setup({ seen: 2 }).live.check(), 'same');
  assert.equal(await setup({ allowed: false }).live.check(), 'off');
  assert.equal(await setup({ state: 'offline' }).live.check(), 'off');
  assert.equal(await setup({ after: null }).live.check(), 'same', 'the pull brought nothing new');
  assert.equal(await setup({ listing: async () => [] }).live.check(), 'same', 'not on the server');
  assert.equal(await setup({ listing: async () => { throw new Error('down'); } }).live.check(), 'same');
  const none = setup();
  none.storage.setItem('studbench.models', '{}');
  assert.equal(await none.live.check(), 'none', 'the open model is not a kept one');
});

test('changes made here are not overwritten: a note says it changed elsewhere, once', async () => {
  const s = setup({ edited: true });
  assert.equal(await s.live.check(), 'edited');
  assert.equal(await s.live.check(), 'edited');
  assert.equal(s.notices.length, 1);
  assert.match(s.notices[0], /House was changed elsewhere/);
  assert.ok(!s.calls.includes('sync main'));
});

test('one look at a time; start and stop the timer', async () => {
  let release;
  const s = setup({ listing: () => new Promise((done) => { release = () => done([{ name: 'House', rev: 2 }]); }) });
  const first = s.live.check();
  assert.equal(await s.live.check(), 'off', 'busy');
  release();
  assert.equal(await first, 'reloaded');
  s.live.start();
  assert.equal(s.timer().ms, 2000);
  assert.equal(s.live.running, true);
  s.timer().fn();
  s.live.stop();
  assert.equal(s.live.running, false);
  assert.equal(s.timer(), null);
});
