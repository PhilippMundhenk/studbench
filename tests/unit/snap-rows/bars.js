// The snap matrix's rows for bars and clips (#167): a bar into a level clip (on its side), a flag's clip
// onto a pole. Hand-written stand-ins built from the same primitives as the library's files.
import { barJoints, barPlacement } from '../../../public/js/bars.js';

const I = '1 0 0 0 1 0 0 0 1';
const CLIP_PLATE = `0 Plate 1 x 1 with Clip Horizontal\n1 16 0 0 -20 ${I} clip3.dat`; // 6019
const FLAG = `0 Flag 2 x 2 Square\n1 16 0 4 0 ${I} clip1.dat\n1 16 0 36 0 ${I} clip1.dat`; // 2335
const place = (own, targets, ray, options) => barPlacement({ own, targets, ray, ...options });
const joints = (list) => barJoints(list);

export const BAR_ROWS = [
  {
    family: 'bars and clips', id: 'a bar 3L into a level clip, on its side', issue: 167, source: 'primitives',
    female: { part: '6019.dat', text: CLIP_PLATE, position: { x: 0, y: -8, z: 10 } }, male: { part: '87994.dat' },
    place, joints,
    fit: { position: { x: -30, y: -6, z: -10 }, rotation: 1, swing: 0, tilt: 2 },
    turn: { options: { roll: 1 }, expect: { position: { x: 30, y: -6, z: -10 }, rotation: 3, swing: 0, tilt: 2 } },
    wrong: [{ part: '3001.dat', why: 'no bar' }, { part: '6019.dat', text: CLIP_PLATE, why: 'a clip into a clip' }],
    range: { inside: 10, outside: 30 },
    sizes: { '6019.dat': { w: 1, d: 1, h: 8 }, '87994.dat': { w: 1, d: 1, h: 60 } },
  },
  {
    family: 'bars and clips', id: 'a flag\'s clip onto a pole, turned round it', issue: 167, source: 'primitives',
    female: { part: '87994.dat', position: { x: 100, y: -60, z: 0 } }, male: { part: '2335.dat', text: FLAG },
    place, joints,
    fit: { position: { x: 100, y: -34, z: 0 }, rotation: 0, swing: 0, tilt: 0 },
    turn: { options: { angle: 22.5 }, expect: { position: { x: 100, y: -34, z: 0 }, rotation: 0, swing: 22.5, tilt: 0 } },
    wrong: [{ part: '87994.dat', why: 'a bar on a bar' }, { part: '3001.dat', why: 'no clip' }],
    range: { inside: 10, outside: 30 },
    sizes: { '87994.dat': { w: 1, d: 1, h: 60 }, '2335.dat': { w: 1, d: 3, h: 40 } },
  },
];
