// The snap matrix's rows for hinges and turntables (#165): hinge brick tops, turntables, finger hinge
// plates and click hinges. Hand-written stand-ins; the numbers are in docs/SOURCES.md.
import { twoHinges } from './stacks.js';

const I = '1 0 0 0 1 0 0 0 1';
const range = { inside: 10, outside: 30 };

export const HINGE_ROWS = [
  {
    family: 'hinges', id: 'hinge brick 1 x 2: top on base, bent about x', issue: 165, source: 'table',
    female: { part: '3937.dat', position: { x: 0, y: -24, z: 0 } }, male: { part: '3938.dat' },
    fit: { position: { x: 0, y: -24, z: 0 }, rotation: 0, swing: 0 },
    stack: twoHinges,
    turn: { options: { angle: 45 }, expect: { position: { x: 0, y: -21.071, z: -7.071 }, rotation: 0, swing: 0, bend: 45 } },
    wrong: [{ part: '3679.dat', why: 'a turntable top is no hinge top' }, { part: '3937.dat', why: 'a base on a base' }],
    range, sizes: { '3937.dat': { w: 2, d: 1, h: 24 }, '3938.dat': { w: 2, d: 1, h: 16 } },
  },
  {
    family: 'hinges', id: 'turntable 2 x 2: top on base, turned about y', issue: 165, source: 'table',
    female: { part: '3680.dat', position: { x: 100, y: -8, z: 0 } }, male: { part: '3679.dat' },
    fit: { position: { x: 100, y: -8, z: 0 }, rotation: 0, swing: 0 },
    turn: { options: { angle: 15 }, expect: { position: { x: 100, y: -8, z: 0 }, rotation: 0, swing: 15 } },
    wrong: [{ part: '3938.dat', why: 'a hinge top is no turntable top' }, { part: '3404.dat', why: 'the 4 x 4 top on the 2 x 2 base' }],
    range, sizes: { '3680.dat': { w: 2, d: 2, h: 8 }, '3679.dat': { w: 2, d: 2, h: 8 } },
  },
  {
    family: 'hinges', id: 'finger hinge plates end to end, bent about z', issue: 165, source: 'table',
    female: { part: '4275b.dat', position: { x: 0, y: -8, z: 0 } }, male: { part: '4276b.dat' },
    fit: { position: { x: 60, y: -8, z: 0 }, rotation: 2, swing: 0 },
    turn: { options: { angle: 22.5 }, expect: { position: { x: 56.186, y: -19.176, z: 0 }, rotation: 2, swing: 0, bend: 22.5, bendAxis: 'z' } },
    wrong: [{ part: '4275b.dat', why: 'three fingers on three fingers' }, { part: '3938.dat', why: 'another family' }],
    range, sizes: { '4275b.dat': { w: 2, d: 1, h: 8 }, '4276b.dat': { w: 2, d: 1, h: 8 } },
  },
  {
    family: 'hinges', id: 'click hinge standing up: single finger on dual finger', issue: 165, source: 'primitives',
    female: { part: '44302a.dat', text: `1 16 26 2 0 ${I} clh4.dat`, position: { x: 0, y: -8, z: 0 } },
    male: { part: '44301a.dat', text: `1 16 20 2 0 ${I} clh6.dat` },
    fit: { position: { x: 46, y: -8, z: 0 }, rotation: 2, swing: 0 },
    turn: { options: { angle: 22.5 }, expect: { position: { x: 44.478, y: -8, z: -7.654 }, rotation: 2, swing: 22.5 } },
    wrong: [{ part: '44302a.dat', text: `1 16 26 2 0 ${I} clh4.dat`, why: 'dual on dual' }, { part: '3679.dat', why: 'a turntable top' }],
    range, sizes: { '44302a.dat': { w: 2, d: 1, h: 8 }, '44301a.dat': { w: 2, d: 1, h: 8 } },
  },
];
