// The snap matrix's rows for Technic (#168, and #45 for the holes): an axle and a pin into a Technic brick's
// hole, a gear onto an axle. Male pins and axles are read from their primitives. Hand-written stand-ins.
import { studsAndPin } from './stacks.js';

const I = '1 0 0 0 1 0 0 0 1';
const ALONG_X = '0 1 0 -1 0 0 0 0 1';
const BACK_X = '0 -1 0 1 0 0 0 0 1';
const BRICK = `0 Technic Brick 1 x 2 with Hole\n1 16 0 10 10 1 0 0 0 0 1 0 -1 0 peghole.dat\n1 16 0 10 -10 1 0 0 0 0 1 0 1 0 peghole.dat`; // 3700
const AXLE = `0 Technic Axle 2\n1 16 20 0 0 ${BACK_X} axleend2.dat\n1 16 -20 0 0 ${ALONG_X} axleend2.dat`; // 3704
const PIN = `0 Technic Pin\n1 16 0 0 0 ${ALONG_X} connect.dat\n1 16 0 0 0 ${BACK_X} connect.dat`; // 3673
const GEAR = `0 Technic Gear 8\n1 16 0 0 -10 1 0 0 0 0 -1 0 20 0 axlehole.dat\n${Array.from({ length: 8 }, (_, a) => `1 16 ${(7 * Math.cos((a * Math.PI) / 4)).toFixed(3)} ${(7 * Math.sin((a * Math.PI) / 4)).toFixed(3)} 0 ${I} tooth8.dat`).join('\n')}`; // 3647
const range = { inside: 10, outside: 30 };

export const TECHNIC_ROWS = [
  {
    family: 'Technic', id: 'an axle 2 through a Technic brick\'s hole', issue: 168, source: 'primitives',
    female: { part: '3700.dat', text: BRICK, position: { x: 0, y: -24, z: 0 } }, male: { part: '3704.dat', text: AXLE },
    fit: { position: { x: 0, y: -14, z: 10 }, rotation: 1 },
    wrong: [{ part: '3647.dat', text: GEAR, why: 'a hole into a hole' }, { part: '3001.dat', why: 'nothing to put in' }],
    range, sizes: { '3700.dat': { w: 2, d: 1, h: 24 }, '3704.dat': { w: 2, d: 1, h: 8 } },
  },
  {
    family: 'Technic', id: 'a pin into a Technic brick\'s hole', issue: 168, source: 'primitives',
    female: { part: '3700.dat', text: BRICK, position: { x: 0, y: -24, z: 0 } }, male: { part: '3673.dat', text: PIN },
    fit: { position: { x: 0, y: -14, z: -10 }, rotation: 1 },
    stack: studsAndPin,
    wrong: [{ part: '3647.dat', text: GEAR, why: 'a hole into a hole' }, { part: '3001.dat', why: 'nothing to put in' }],
    range, sizes: { '3700.dat': { w: 2, d: 1, h: 24 }, '3673.dat': { w: 2, d: 1, h: 8 } },
  },
  {
    family: 'Technic', id: 'a gear onto an axle', issue: 168, source: 'primitives',
    female: { part: '3704.dat', text: AXLE, position: { x: 0, y: -40, z: 0 }, rotation: 1 }, male: { part: '3647.dat', text: GEAR },
    fit: { position: { x: 0, y: -40, z: -10 }, rotation: 0 },
    wrong: [{ part: '3673.dat', text: PIN, why: 'a pin on an axle' }, { part: '3001.dat', why: 'no hole' }],
    // the axle stands in for something that holds it: its box reaches the baseplate
    range, sizes: { '3704.dat': { w: 1, d: 2, h: 40 }, '3647.dat': { w: 1, d: 1, h: 8 } },
  },
];
