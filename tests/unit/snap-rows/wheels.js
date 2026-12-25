// The snap matrix's rows for wheels (#160): a rim on a wheel holder's pin, a tyre on its rim.
const HOLDER = `0 Plate 2 x 2 with 2 Wheel Pins\n1 16 22 5 0 0 -1 0 1 0 0 0 0 1 wpin2.dat\n1 16 -22 5 0 0 1 0 -1 0 0 0 0 -1 wpin2.dat`; // 4600
const range = { inside: 10, outside: 30 };

export const WHEEL_ROWS = [
  {
    family: 'wheels', id: 'a rim on a wheel holder\'s pin, turned along it', issue: 160, source: 'primitives',
    female: { part: '4600.dat', text: HOLDER, position: { x: 0, y: -8, z: 10 } }, male: { part: '4624.dat' },
    fit: { position: { x: 28, y: -3, z: 10 }, rotation: 1 },
    wrong: [{ part: '3641.dat', why: 'a tyre goes on a rim, not on a pin' }, { part: '3001.dat', why: 'nothing to put on' }],
    range, sizes: { '4600.dat': { w: 2, d: 2, h: 8 }, '4624.dat': { w: 1, d: 1, h: 8 } },
  },
  {
    family: 'wheels', id: 'a tyre on its rim, the rim\'s place and turn', issue: 160, source: 'table',
    female: { part: '4624.dat', position: { x: 28, y: -3, z: 10 }, rotation: 1, kind: 'tyre' }, male: { part: '3641.dat' },
    fit: { position: { x: 28, y: -3, z: 10 }, rotation: 1 },
    wrong: [{ part: '6015.dat', why: 'a tyre too big for this rim (the radius check)' }, { part: '4624.dat', why: 'a rim on a rim' }],
    // the rim stands in for its holder: its box reaches the baseplate
    range, sizes: { '4624.dat': { w: 1, d: 1, h: 3 }, '3641.dat': { w: 1, d: 1, h: 8 } },
  },
];
