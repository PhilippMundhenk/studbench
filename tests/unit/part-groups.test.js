// The picture groups of the kids palette (#98): which group a part goes to, what kids mode leaves out,
// favourites first, sub-groups of large groups.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FAVOURITES, GROUPS, SPLIT_FROM, favouritesFirst, groupOf, groupParts, hiddenForKids, subgroupOf } from '../../public/js/part-groups.js';
import { PARTS, STARTER_PARTS } from '../../public/js/palette.js';

const e = (part, name, category = '') => ({ part, name, category: category || name.split(' ')[0] });

test('a part goes to a group by its LDraw category, else by the first word of its name, else to More', () => {
  assert.equal(groupOf(e('3001.dat', 'Brick 2 x 4')), 'bricks');
  assert.equal(groupOf(e('3020.dat', 'Plate 2 x 4', 'Plates')), 'plates'); // the built-in categories
  assert.equal(groupOf(e('3039.dat', 'Slope 45 2 x 2')), 'slopes');
  assert.equal(groupOf(e('3700.dat', 'Technic Brick 1 x 2 with Hole', 'Technic')), 'technic');
  assert.equal(groupOf(e('973.dat', 'Minifig Torso', 'Minifig')), 'figures');
  assert.equal(groupOf(e('x1.dat', 'Cape Cloth', 'Minifig Cloth')), 'figures'); // a minifig category not listed
  assert.equal(groupOf(e('60592.dat', 'Window 1 x 2 x 2 Flat Front')), 'windows');
  assert.equal(groupOf(e('4624.dat', 'Wheel 8mm D. x 6mm')), 'wheels');
  assert.equal(groupOf(e('3741.dat', 'Plant Flower Stem')), 'nature');
  assert.equal(groupOf(e('3659.dat', 'Arch 1 x 4')), 'shapes');
  assert.equal(groupOf(e('4589.dat', 'Cone 1 x 1')), 'round');
  assert.equal(groupOf(e('x2.dat', 'Gizmo 1 x 1', '')), 'more');
  assert.equal(groupOf({ part: 'x3.dat' }), 'more');
});

test('kids mode leaves out stickers, printed variants, very large plates and other systems', () => {
  assert.equal(hiddenForKids(e('3001.dat', 'Brick 2 x 4')), false);
  assert.equal(hiddenForKids(e('s1.dat', 'Sticker 1 x 6 with Arrow')), true);
  assert.equal(hiddenForKids(e('973p01.dat', 'Minifig Torso with Red Pattern', 'Minifig')), true);
  assert.equal(hiddenForKids(e('3001p11.dat', 'Brick 2 x 4 Printed', 'Brick')), true);
  assert.equal(hiddenForKids(e('3811.dat', 'Baseplate 32 x 32')), true);
  assert.equal(hiddenForKids(e('91405.dat', 'Plate 16 x 16')), true);
  assert.equal(hiddenForKids(e('3958.dat', 'Plate 6 x 6')), false);
  assert.equal(hiddenForKids(e('3437.dat', 'Duplo Brick 2 x 2')), true);
  assert.equal(hiddenForKids(e('x.dat', 'Brick 1 x 1', 'Znap')), true);
  assert.equal(hiddenForKids({ part: 'y.dat' }), false);
});

test('sub-groups: round, 1 x n, 2 x n, special', () => {
  assert.equal(subgroupOf(e('3005.dat', 'Brick 1 x 1')), '1xn');
  assert.equal(subgroupOf(e('3245.dat', 'Brick 1 x 2 x 2')), '1xn');
  assert.equal(subgroupOf(e('3001.dat', 'Brick  2 x  4')), '2xn');
  assert.equal(subgroupOf(e('3062.dat', 'Brick 1 x 1 Round')), 'round');
  assert.equal(subgroupOf(e('3004.dat', 'Brick 1 x 2 with Groove')), 'special');
});

test('favourites come first, in their order, then the rest by name', () => {
  const list = [e('9.dat', 'Brick 1 x 9'), e('3001.dat', 'Brick 2 x 4'), e('3005.dat', 'Brick 1 x 1'), e('8.dat', 'Brick 1 x 10')];
  assert.deepEqual(favouritesFirst(list).map((p) => p.part), ['3005.dat', '3001.dat', '9.dat', '8.dat']);
  assert.deepEqual(FAVOURITES.slice(0, STARTER_PARTS.length), [...STARTER_PARTS]);
  assert.equal(new Set(FAVOURITES).size, FAVOURITES.length);
});

test('the built-in parts: Favourites are the starter set, every part is in a group, small groups are not split', () => {
  const groups = groupParts(PARTS);
  assert.deepEqual(groups.map((g) => g.id), ['favourites', 'bricks', 'plates', 'technic', 'shapes']);
  assert.deepEqual(groups[0].parts.map((p) => p.part), [...STARTER_PARTS]);
  assert.equal(groups.slice(1).reduce((n, g) => n + g.parts.length, 0), PARTS.length);
  assert.ok(groups.every((g) => g.subgroups === null && g.icon && g.picture));
  assert.equal(groups[1].picture, '3001.dat');
  assert.equal(groups.find((g) => g.id === 'shapes').picture, '3937.dat'); // its own picture part is not in the list
});

test('a large group shows its sub-groups; one with a single kind of part does not', () => {
  const bricks = [
    ...Array.from({ length: 10 }, (_, i) => e(`a${i}.dat`, `Brick 1 x ${i + 1}`)),
    ...Array.from({ length: 10 }, (_, i) => e(`b${i}.dat`, `Brick 2 x ${i + 1}`)),
    ...Array.from({ length: 6 }, (_, i) => e(`c${i}.dat`, `Brick ${i + 1} x ${i + 1} Round`)),
    e('d.dat', 'Brick 1 x 2 with Groove'),
  ];
  assert.ok(bricks.length > SPLIT_FROM);
  const [group] = groupParts(bricks);
  assert.equal(group.id, 'bricks');
  assert.deepEqual(group.subgroups.map((s) => [s.id, s.parts.length]), [['round', 6], ['1xn', 10], ['2xn', 10], ['special', 1]]);
  const plates = Array.from({ length: 30 }, (_, i) => e(`p${i}.dat`, `Plate 1 x ${i + 1}`));
  assert.equal(groupParts(plates)[0].subgroups, null);
  assert.equal(GROUPS.at(-1).id, 'more');
});

test('every big group has sub-groups a child recognises (#156)', async () => {
  const { GROUP_SUBGROUPS } = await import('../../public/js/part-groups.js');
  const cases = {
    technic: [['Technic Beam 5', 'beams'], ['Technic Liftarm 1 x 3 Thick', 'beams'], ['Technic Pin with Friction', 'pins'], ['Technic Axle 4', 'pins'],
      ['Technic Gear 24 Tooth', 'gears'], ['Technic Angle Connector #1', 'connectors'], ['Technic Cross Block 1 x 2', 'connectors'],
      ['Technic Panel Fairing #1', 'panels'], ['Technic Shock Absorber', 'special']],
    wheels: [['Wheel Rim 8 x 11', 'tyres'], ['Tyre 6/ 50 x 8', 'tyres'], ['Wheel Holder 2 x 2', 'holders'], ['Car Mudguard 2 x 4', 'holders'], ['Car Base 4 x 5', 'vehicle']],
    windows: [['Glass for Window 1 x 2 x 2', 'panes'], ['Door 1 x 4 x 6 Frame', 'doors'], ['Window 1 x 2 x 2', 'frames'], ['Fence 1 x 4 x 1', 'special']],
    figures: [['Minifig Hips and Legs (Standing)', 'assembled'], ['Minifig Torso with Arms and Yellow Hands Pattern', 'assembled'],
      ['Minifig Torso with Blue Arms and Hands with Castle Chainmail Pattern', 'assembled'], ['Minifig Torso with Dual Mould Arms and Hands', 'assembled'],
      ['Minifig Hair Male', 'hats'], ['Minifig Head', 'heads'], ['Minifig Hips', 'legs'], ['Minifig Leg Left', 'legs'], ['Minifig Torso', 'bodies'],
      ['Minifig Arm Right', 'bodies'], ['Minifig Cup', 'tools']],
    slopes: [['Slope Brick Curved 2 x 1', 'curved'], ['Slope Brick 45 2 x 1 Inverted', 'inverted'], ['Slope Brick 45 2 x 2', 'straight'], ['Slope Brick 45 2 x 2 Double Convex', 'special']],
    nature: [['Plant Flower', 'plants'], ['Animal Cow', 'animals'], ['Rock 4 x 4', 'special']],
    shapes: [['Arch 1 x 4', 'arches'], ['Hinge 1 x 2 Base', 'hinges'], ['Bracket 1 x 2 - 1 x 2', 'brackets'], ['Bar 3L', 'bars'], ['Panel 1 x 4 x 3', 'special']],
    round: [['Cone 1 x 1', 'cones'], ['Dish 4 x 4 Inverted', 'dishes'], ['Cylinder 2 x 2', 'special']],
  };
  for (const [group, list] of Object.entries(cases)) {
    for (const [name, id] of list) assert.equal(subgroupOf(e('x.dat', name), group), id, `${group}: ${name}`);
    assert.ok(GROUP_SUBGROUPS[group].length >= 3, group);
  }
  assert.equal(subgroupOf({ part: 'x.dat', name: 'Minifig Cap', category: 'Minifig Headwear' }, 'figures'), 'hats');
  assert.equal(subgroupOf({ part: 'x.dat', name: 'Minifig Scarf', category: 'Minifig Neckwear' }, 'figures'), 'bodies');
  assert.equal(subgroupOf({ part: 'x.dat', name: 'Leaves', category: 'Plant' }, 'nature'), 'plants');
  assert.equal(subgroupOf({ part: 'x.dat', name: 'Spider', category: 'Animal' }, 'nature'), 'animals');
  assert.equal(subgroupOf(e('x.dat', 'Brick 2 x 4'), 'favourites'), '2xn'); // a group without rules: the bricks' rules
  // a big Technic group is split, a small one is not
  const technic = (n) => groupParts(Array.from({ length: n }, (_, i) => ({ part: `t${i}.dat`, name: i % 2 ? `Technic Beam ${i}` : `Technic Gear ${i} Tooth`, category: 'Technic' }))).find((g) => g.id === 'technic');
  assert.equal(technic(SPLIT_FROM).subgroups, null);
  assert.deepEqual(technic(SPLIT_FROM + 2).subgroups.map((s) => s.id), ['gears', 'beams']);
});

test('the assembled figure parts come first in the figures group, plain ones before printed ones (#184)', () => {
  const names = [['3626c.dat', 'Minifig Head with Hollow Stud'], ['76382p1f.dat', 'Minifig Torso with Arms and Hands with Buttons and Police Badge Plain Pattern'],
    ['3901.dat', 'Minifig Hair Male'], ['76382p00.dat', 'Minifig Torso with Arms and Yellow Hands Pattern'], ['73200b-f1.dat', 'Minifig Hips and Legs (Standing)'],
    ...Array.from({ length: SPLIT_FROM }, (_, i) => [`t${i}.dat`, `Minifig Tool ${i}`])];
  const [figures] = groupParts(names.map(([part, name]) => e(part, name, 'Minifig')));
  assert.equal(figures.id, 'figures');
  assert.equal(figures.subgroups[0].id, 'assembled');
  assert.deepEqual(figures.subgroups[0].parts.map((x) => x.part), ['73200b-f1.dat', '76382p00.dat', '76382p1f.dat']);
});
