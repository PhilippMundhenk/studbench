// Kids mode's catalogue sizes (#156): small (the hand-picked list), medium, all; tiny parts; only owned parts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEFAULT_SIZE, MEDIUM_EXTRA, SIZES, baseOf, catalogue, mediumParts, ownsPart, readKidsSettings, smallParts, tiny, wider, writeKidsSettings } from '../../public/js/kids-catalogue.js';
import { GROUPS, GROUP_SUBGROUPS, MAX_TILES, SPLIT_FROM, groupParts } from '../../public/js/part-groups.js';

const e = (part, name, category = '') => ({ part, name, category });
const LIST = JSON.parse(readFileSync(new URL('../../public/data/kids-parts.json', import.meta.url), 'utf8'));

test('the small catalogue is a plain list of about 300 parts, with a reason per group', () => {
  const small = smallParts(LIST);
  assert.ok(small.size >= 250 && small.size <= 350, `${small.size} parts`);
  for (const [id, group] of Object.entries(LIST.groups)) {
    assert.ok(GROUPS.some((g) => g.id === id), id);
    assert.match(group.reason, /\w{3}/, id);
    for (const part of group.parts) assert.match(part, /^[\w-]+\.dat$/, part);
  }
  assert.equal(new Set(Object.values(LIST.groups).flatMap((g) => g.parts)).size, small.size, 'no part twice');
  for (const bad of [null, 'x', {}, { groups: 3 }, { groups: { a: null, b: { parts: 'x' } } }]) assert.equal(smallParts(bad).size, 0);
  assert.deepEqual([...smallParts({ groups: { a: { parts: ['3001.dat', '../x', 5] } } })], ['3001.dat']);
});

test('every kids group of the small catalogue holds at most about 24 parts or is split; Technic is split', () => {
  for (const [id, group] of Object.entries(LIST.groups)) {
    if (group.parts.length > SPLIT_FROM) assert.ok(GROUP_SUBGROUPS[id], `${id} has ${group.parts.length} parts and sub-groups`);
  }
  // Technic's small list, with names as the library gives them: five sub-groups of at most 24
  const names = ['Technic Beam 5', 'Technic Pin with Friction', 'Technic Gear 8 Tooth', 'Technic Cross Block 1 x 2', 'Technic Panel Fairing #1', 'Technic Axle 4', 'Technic Beam 7', 'Technic Beam 3 x 0.5 Liftarm'];
  const entries = LIST.groups.technic.parts.map((part, i) => e(part, names[i % names.length], 'Technic'));
  const [technic] = groupParts(catalogue(entries, { size: 'small', small: smallParts(LIST) }));
  assert.equal(technic.id, 'technic');
  assert.deepEqual(technic.subgroups.map((s) => s.id), ['gears', 'panels', 'connectors', 'pins', 'beams']);
  for (const s of technic.subgroups) assert.ok(s.parts.length <= MAX_TILES, `${s.id}: ${s.parts.length}`);
});

test('tiny technical parts and files that are no parts are left out of small and medium', () => {
  for (const name of ['Technic Bush 1/2 Smooth', 'Technic Pin 1/2', 'Technic Axle Joiner', 'Technic Axle Connector 2L', '~Moved to 3023b', '=Brick 2 x 4', 'Technic  Bush with Two Flanges']) assert.equal(tiny(e('x.dat', name)), true, name);
  for (const name of ['Plant Bush', 'Technic Pin Long with Stop Bush', 'Technic Pin', 'Brick 2 x 4']) assert.equal(tiny(e('x.dat', name)), false, name);
});

test('small, medium and all; what kids never get; a listed file found by its number in another library', () => {
  const entries = [
    e('3001.dat', 'Brick 2 x 4'), e('3023.dat', 'Plate 1 x 2'), e('4265a.dat', 'Technic Bush 1/2 Type 1', 'Technic'),
    e('3001p11.dat', 'Brick 2 x 4 with Pattern'), e('3437.dat', 'Duplo Brick 2 x 2', 'Duplo'),
    ...Array.from({ length: MEDIUM_EXTRA + 5 }, (_, i) => e(`b${i}.dat`, `Brick 1 x 1 variant ${String(i).padStart(3, '0')}`)),
  ];
  const small = new Set(['3001.dat', '3023b.dat', '4265a.dat', 'gone.dat']);
  const parts = (list) => list.map((x) => x.part);
  assert.deepEqual(parts(catalogue(entries, { size: 'small', small })), ['3001.dat', '3023.dat']);
  const medium = catalogue(entries, { size: 'medium', small });
  assert.equal(medium.length, 2 + MEDIUM_EXTRA);
  assert.ok(!medium.some((x) => x.part === '4265a.dat'));
  assert.equal(catalogue(entries, { size: 'all', small }).length, entries.length - 2); // no pattern, no Duplo
  assert.equal(catalogue(entries, { size: 'all', small, allParts: true }).length, entries.length);
  assert.deepEqual(catalogue(entries), []); // the defaults: small, an empty list
  assert.equal(baseOf('3023b.dat'), '3023');
  assert.equal(baseOf('u9519.dat'), 'u9519');
});

test('only what we have keeps the parts the family owns in any colour', () => {
  const entries = [e('3001.dat', 'Brick 2 x 4'), e('3003.dat', 'Brick 2 x 2'), e('3004.dat', 'Brick 1 x 2')];
  const owned = new Map([['3001|4', 2], ['3003|1', 0], ['30011|4', 1]]);
  assert.equal(ownsPart(owned, '3001.dat'), true);
  assert.equal(ownsPart(owned, '3003.dat'), false);
  assert.deepEqual(catalogue(entries, { size: 'all', owned }).map((x) => x.part), ['3001.dat']);
});

test('sizes go from small to all; the settings are kept per profile', () => {
  assert.deepEqual(SIZES, ['small', 'medium', 'all']);
  assert.equal(DEFAULT_SIZE, 'small');
  assert.equal(wider('small'), 'medium');
  assert.equal(wider('medium'), 'all');
  assert.equal(wider('all'), null);
  const data = new Map();
  const storage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) };
  assert.deepEqual(readKidsSettings(storage, 'p1'), { size: 'small', owned: false });
  assert.deepEqual(readKidsSettings(storage, 'p1', 'all'), { size: 'all', owned: false });
  assert.equal(writeKidsSettings(storage, 'p1', { size: 'medium', owned: true }), true);
  assert.equal(writeKidsSettings(storage, 'p2', { size: 'huge' }), true);
  assert.deepEqual(readKidsSettings(storage, 'p1'), { size: 'medium', owned: true });
  assert.deepEqual(readKidsSettings(storage, 'p2'), { size: 'small', owned: false });
  data.set('studbench.kidsCatalogue', '{broken');
  assert.deepEqual(readKidsSettings(storage, 'p1'), { size: 'small', owned: false });
  assert.equal(writeKidsSettings(storage, 'p1', { size: 'all' }), true); // a broken entry is replaced
  assert.deepEqual(readKidsSettings(storage, 'p1'), { size: 'all', owned: false });
  const refusing = { getItem: () => null, setItem: () => { throw new Error('full'); } };
  assert.equal(writeKidsSettings(refusing, 'p1', { size: 'all' }), false);
});

test('figures (#184): assembled hips and legs and torsos first, printed ones picked with a reason, single parts in medium', () => {
  const figures = LIST.groups.figures;
  assert.deepEqual(figures.parts.slice(0, 2), ['73200b-f1.dat', '76382p00.dat']);
  for (const [part, why] of Object.entries(figures.picked)) {
    assert.ok(figures.parts.includes(part), part);
    assert.match(why, /\w{3}/, part);
  }
  const medium = mediumParts(LIST);
  assert.deepEqual([...medium].sort(), ['3815b.dat', '3816c.dat', '3817c.dat', '3818.dat', '3819.dat', '3820.dat', '76382.dat', '973.dat']);
  for (const part of medium) assert.ok(!smallParts(LIST).has(part), `${part} is not in small`);
  assert.equal(mediumParts(null).size, 0);
  // a printed torso kids get only because it is picked; the single parts only from medium on
  const entries = [
    e('76382p1f.dat', 'Minifig Torso with Arms and Hands with Buttons and Police Badge Plain Pattern', 'Minifig'),
    e('76382p99.dat', 'Minifig Torso with Arms and Hands with Hoodie Pattern', 'Minifig'),
    e('3818.dat', 'Minifig Arm Right', 'Minifig'), e('3001.dat', 'Brick 2 x 4'),
  ];
  const small = new Set(['76382p1f.dat', '3001.dat']);
  const parts = (list) => list.map((x) => x.part).sort();
  assert.deepEqual(parts(catalogue(entries, { size: 'small', small, medium: new Set(['3818.dat']) })), ['3001.dat', '76382p1f.dat']);
  assert.deepEqual(parts(catalogue(entries, { size: 'medium', small, medium: new Set(['3818.dat']) })), ['3001.dat', '3818.dat', '76382p1f.dat']);
  assert.deepEqual(parts(catalogue(entries, { size: 'all', small })), ['3001.dat', '3818.dat', '76382p1f.dat']); // no unpicked print
});
