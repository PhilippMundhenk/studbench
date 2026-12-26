// The snap matrix's rows for minifigures (#162): the torso on the hips and legs, the head on the neck, a
// tool in a hand, a plain bar in a hand (#220). The LDraw Minifig offsets; hand-written stand-ins.
import { barJoints, barPlacement } from '../../../public/js/bars.js';

const I = '1 0 0 0 1 0 0 0 1';
const LEGS = `0 Minifig Hips and Legs\n1 16 0 0 0 ${I} 3815b.dat\n1 16 0 12 0 ${I} 3816c.dat\n1 16 0 12 0 ${I} 3817c.dat`; // 73200b-f1
const range = { inside: 10, outside: 40 }; // a figure's joint is found up to 32 LDU from the pointer
const SIZES = { '73200b-f1.dat': { w: 2, d: 1, h: 40 }, '973.dat': { w: 2, d: 1, h: 32 }, '3626c.dat': { w: 1, d: 1, h: 24 }, '3820.dat': { w: 1, d: 1, h: 12 }, '3837.dat': { w: 1, d: 1, h: 40 } };

export const MINIFIG_ROWS = [
  {
    family: 'minifigures', id: 'a torso on the hips and legs', issue: 162, source: 'table',
    female: { part: '73200b-f1.dat', text: LEGS, position: { x: 0, y: -40, z: 10 } }, male: { part: '973.dat' },
    fit: { position: { x: 0, y: -72, z: 10 }, rotation: 0 },
    wrong: [{ part: '3626c.dat', why: 'a head goes on the neck' }, { part: '3001.dat', why: 'no Minifig joint' }],
    range, sizes: SIZES,
  },
  {
    family: 'minifigures', id: 'a head on the neck, facing the figure\'s way', issue: 162, source: 'table',
    female: { part: '973.dat', position: { x: 0, y: -40, z: 10 }, rotation: 2 }, male: { part: '3626c.dat' },
    fit: { position: { x: 0, y: -64, z: 10 }, rotation: 2 },
    wrong: [{ part: '3837.dat', why: 'a tool goes in a hand' }, { part: '973.dat', why: 'a torso on a torso' }],
    range, sizes: { ...SIZES, '973.dat': { w: 2, d: 1, h: 40 } },
  },
  {
    family: 'minifigures', id: 'a shovel in a hand, by its grip', issue: 162, source: 'table',
    female: { part: '3820.dat', position: { x: 0, y: -12, z: 10 }, kind: 'fig', at: 1 }, male: { part: '3837.dat' },
    fit: { position: { x: 0, y: -42.823, z: 0.105 }, rotation: 0 },
    wrong: [{ part: '3626c.dat', why: 'a head in a hand' }, { part: '3001.dat', why: 'no grip' }],
    range, sizes: SIZES,
  },
  {
    family: 'minifigures', id: 'a plain bar in a hand, at a tool\'s grip', issue: 220, source: 'table',
    female: { part: '3820.dat', position: { x: 0, y: -12, z: 10 }, kind: 'clip' }, male: { part: '87994.dat' },
    place: (own, targets, ray, options) => barPlacement({ own, targets, ray, ...options }), joints: (list) => barJoints(list),
    fit: { position: { x: 0, y: -42.823, z: 0.105 }, rotation: 0, swing: 0, tilt: 0 }, // upright, the bar's middle in the grip
    turn: { options: { roll: 1 }, expect: { position: { x: 0, y: -42.823, z: 0.105 }, rotation: 1, swing: 0, tilt: 0 } },
    wrong: [{ part: '3001.dat', why: 'no bar' }, { part: '3837.dat', why: 'a tool goes in by its own grip' }, { part: '3820.dat', why: 'a hand in a hand' }],
    range: { inside: 10, outside: 30 },
    sizes: { ...SIZES, '87994.dat': { w: 1, d: 1, h: 60 } },
  },
];
