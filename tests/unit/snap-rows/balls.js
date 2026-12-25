// The snap matrix's rows for ball joints and tow balls (#169): a trailer's socket on a car's tow ball, a
// Joint-8 ball in its socket. Tow balls from the table, Joint-8 from its primitives.
const I = '1 0 0 0 1 0 0 0 1';
const BALL_PLATE = `0 Plate 1 x 2 with Ball Joint-8 on Side\n1 16 0 4 -20 ${I} joint8ball.dat`; // 14417
const SOCKET_PLATE = `0 Plate 1 x 2 with Socket Joint-8\n1 16 30 4 0 ${I} joint8socket1.dat`; // 14418
const range = { inside: 10, outside: 30 };

export const BALL_ROWS = [
  {
    family: 'ball joints', id: 'a trailer\'s tow ball socket on a car\'s tow ball, turned about it', issue: 169, source: 'table',
    female: { part: '3184.dat', position: { x: 0, y: -8, z: 10 } }, male: { part: '3183a.dat' },
    fit: { position: { x: 0, y: -8, z: -40.5 }, rotation: 2, swing: 0 },
    turn: { options: { angle: 22.5 }, expect: { position: { x: -8.61, y: -8, z: -38.787 }, rotation: 2, swing: 22.5 } },
    wrong: [{ part: '14417.dat', text: BALL_PLATE, why: 'a Joint-8 ball on a tow ball' }, { part: '3184.dat', why: 'a ball on a ball' }],
    range, sizes: { '3184.dat': { w: 4, d: 1, h: 8 }, '3183a.dat': { w: 4, d: 1, h: 8 } },
  },
  {
    family: 'ball joints', id: 'a Joint-8 ball in its socket, the parts facing each other', issue: 169, source: 'primitives',
    female: { part: '14418.dat', text: SOCKET_PLATE, position: { x: 0, y: -8, z: 0 } }, male: { part: '14417.dat', text: BALL_PLATE },
    fit: { position: { x: 50, y: -8, z: 0 }, rotation: 1, swing: 0 },
    turn: { options: { angle: 22.5 }, expect: { position: { x: 48.478, y: -8, z: -7.654 }, rotation: 1, swing: 22.5 } },
    wrong: [{ part: '3184.dat', why: 'a tow ball in a Joint-8 socket' }, { part: '14418.dat', text: SOCKET_PLATE, why: 'a socket in a socket' }],
    range, sizes: { '14418.dat': { w: 2, d: 1, h: 8 }, '14417.dat': { w: 2, d: 1, h: 8 } },
  },
];
