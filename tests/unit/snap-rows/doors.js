// The snap matrix's rows for doors and windows (#153): a door into its frame, swung open by Turn.
const range = { inside: 10, outside: 120 }; // a frame's hinge line is found up to 40 LDU from the pointer, on either side

export const DOOR_ROWS = [
  {
    family: 'doors and windows', id: 'a door 1 x 4 x 6 into its frame, swung 45 degrees open', issue: 153, source: 'table',
    female: { part: '60596.dat', position: { x: 0, y: -144, z: 10 } }, male: { part: '60623.dat' },
    fit: { position: { x: -32, y: -144, z: 15 }, rotation: 0, swing: 0 },
    turn: { options: { step: 1 }, expect: { position: { x: -32, y: -144, z: 15 }, rotation: 3, swing: 45 } },
    wrong: [{ part: '3854.dat', why: 'a window pane is another family' }, { part: '3001.dat', why: 'no hinge' }],
    range, sizes: { '60596.dat': { w: 4, d: 1, h: 144 }, '60623.dat': { w: 4, d: 1, h: 140 } },
  },
];
