import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ANIMALS, MAIN, addProfile, avatarOf, forgetProfileModels, nameProblem, profileStorage, readProfiles, removeProfile, setKids, writeProfiles } from '../../public/js/profiles.js';

const memory = (data = {}) => ({
  data,
  getItem: (k) => (k in data ? data[k] : null),
  setItem: (k, v) => { data[k] = v; },
  removeItem: (k) => { delete data[k]; },
});

test('without data there is one main profile; damaged data is ignored', () => {
  assert.deepEqual(readProfiles(memory()), { active: MAIN, list: [{ id: MAIN, name: 'Family', kids: false }] });
  assert.equal(readProfiles(memory({ 'studbench.profiles': '{oops' })).active, MAIN);
  const odd = readProfiles(memory({ 'studbench.profiles': JSON.stringify({ active: 'gone', list: [{ id: 'p1', name: 'x'.repeat(50), kids: 'yes' }, { id: 'bad id', name: 'y' }, null, { id: 5 }] }) }));
  assert.equal(odd.active, MAIN);
  assert.deepEqual(odd.list.map((p) => [p.id, p.name.length, p.kids]), [[MAIN, 9, false], ['p1', 30, false]]);
  assert.equal(readProfiles(memory({ 'studbench.profiles': '{"list":5}' })).list.length, 1);
});

test('profiles are added, switched on and off, removed and written', () => {
  let state = readProfiles(memory());
  assert.equal(nameProblem(state, '  '), 'Type a name for the profile first.');
  assert.match(nameProblem(state, 'x'.repeat(31)), /at most 30/);
  assert.match(nameProblem(state, 'grown-ups'), /already/);
  assert.equal(nameProblem(state, 'Mia'), '');
  state = addProfile(state, ' Mia ');
  assert.deepEqual(state.list.at(-1), { id: 'p1', name: 'Mia', kids: true });
  assert.equal(state.active, 'p1');
  state = addProfile(state, 'Leo');
  assert.equal(state.list.at(-1).id, 'p2');
  state = setKids(state, 'p2', false);
  assert.equal(state.list.at(-1).kids, false);
  assert.equal(removeProfile(state, MAIN), state);
  assert.equal(removeProfile(state, 'p1').active, 'p2');
  assert.equal(removeProfile(state, 'p2').active, MAIN);
  const store = memory();
  assert.equal(writeProfiles(store, state), '');
  assert.deepEqual(readProfiles(store), state);
  assert.match(writeProfiles({ setItem() { throw new Error('full'); } }, state), /would not keep/);
});

test('each profile has its own current model and list, everything else is shared', () => {
  const raw = memory();
  let id = MAIN;
  const s = profileStorage(raw, () => id);
  s.setItem('studbench.current', 'main model');
  s.setItem('studbench.author', 'someone');
  id = 'p1';
  assert.equal(s.getItem('studbench.current'), null);
  s.setItem('studbench.current', 'kid model');
  s.setItem('studbench.models', '{}');
  assert.equal(s.getItem('studbench.author'), 'someone');
  assert.deepEqual(Object.keys(raw.data).sort(), ['studbench.author', 'studbench.current', 'studbench.profile.p1.current', 'studbench.profile.p1.models']);
  s.removeItem('studbench.current');
  assert.equal(raw.data['studbench.current'], 'main model');
  forgetProfileModels(raw, 'p1');
  assert.deepEqual(Object.keys(raw.data).sort(), ['studbench.author', 'studbench.current']);
});

test('the first profile has a neutral name: the old "Grown-ups" becomes "Family" (#104)', () => {
  const old = memory({ 'studbench.profiles': JSON.stringify({ active: 'main', list: [{ id: 'main', name: 'Grown-ups', kids: false }, { id: 'p1', name: 'Grown-ups', kids: true }] }) });
  assert.deepEqual(readProfiles(old).list.map((p) => p.name), ['Family', 'Grown-ups']);
});

test('every profile has a picture: the family for the first, then an animal and a colour each (#104)', () => {
  assert.deepEqual(avatarOf({ id: MAIN }), { icon: 'users', colour: 0 });
  assert.deepEqual(avatarOf({ id: 'p1' }), { icon: ANIMALS[0], colour: 1 });
  assert.deepEqual(avatarOf({ id: 'p2' }), { icon: ANIMALS[1], colour: 2 });
  assert.equal(avatarOf({ id: `p${ANIMALS.length + 1}` }).icon, ANIMALS[0]);
  assert.equal(avatarOf({ id: 'p8' }).colour, 0);
  assert.deepEqual(avatarOf({ id: 'odd' }), { icon: ANIMALS[0], colour: 1 });
});
