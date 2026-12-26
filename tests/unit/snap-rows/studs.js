// The snap matrix's rows for studs (#161): a brick on a brick's studs, a plate on a jumper half a stud
// over, nothing on a tile. Studs are read from the stud primitives; hand-written stand-ins.
import { placedStuds, placement } from '../../../public/js/snap.js';
import { groupMoves, plateOnHolders, wallGap } from './stacks.js';
import { studsFromLdraw } from '../../../public/js/studs.js';

const I = '1 0 0 0 1 0 0 0 1';
const BRICK = `0 Brick 2 x 4\n1 16 0 0 -10 ${I} stug-1x4.dat\n1 16 0 0 10 ${I} stug-1x4.dat\n1 16 0 4 0 ${I} stug4-1x3.dat`; // 3001
const HOLDER = `0 Plate 2 x 2 with 2 Wheel Pins\n1 16 -10 0 -10 ${I} stud.dat\n1 16 -10 0 10 ${I} stud.dat\n1 16 10 0 -10 ${I} stud.dat\n1 16 10 0 10 ${I} stud.dat`; // 4600
const JUMPER = `0 Plate 1 x 2 with 1 Centre Stud\n1 16 0 4 0 1 0 0 0 -1 0 0 0 1 stud3.dat\n1 16 0 0 0 ${I} stud2.dat`; // 3794b
const TILE = '0 Tile 1 x 2\n4 16 -20 0 -10 20 0 -10 20 0 10 -20 0 10'; // 3069b: no stud primitive
const SIZES = { '3001.dat': { w: 4, d: 2, h: 24 }, '3794b.dat': { w: 2, d: 1, h: 8 }, '3069b.dat': { w: 2, d: 1, h: 8 }, '3023.dat': { w: 2, d: 1, h: 8 }, '3003.dat': { w: 2, d: 2, h: 24 }, '4600.dat': { w: 3, d: 2, h: 10 }, '3020.dat': { w: 4, d: 2, h: 8 } };

/** The app's stud placer (snap.js placement with the studs of the part under the pointer). */
function onStuds(female, text) {
  const size = { ...SIZES[female.part], studs: studsFromLdraw(text).top };
  return (malePart) => (own, targets, ray, { rotation = 0 } = {}) => {
    const p = placement({ x: ray.origin.x, z: ray.origin.z, surface: female.position.y, studs: placedStuds(size, { ...female, rotation: 0 }) }, SIZES[malePart], rotation, []);
    return p.valid ? { position: p.position, rotation, target: 1 } : null;
  };
}
const row = (id, femalePart, text, position, malePart, fit, wrong = []) => {
  const female = { part: femalePart, position };
  return {
    family: 'studs', id, issue: 161, source: 'primitives',
    female: { part: femalePart, text, position }, male: { part: malePart },
    targetAt: () => position, place: onStuds(female, text)(malePart), byStuds: true,
    fit, wrong, range: null, sizes: SIZES,
  };
};

export const STUD_ROWS = [
  row('a brick 2 x 4 on a brick 2 x 4', '3001.dat', BRICK, { x: 0, y: -24, z: 0 }, '3001.dat', { position: { x: 0, y: -48, z: 0 }, rotation: 0 }),
  row('a plate 1 x 2 on a jumper, half a stud over', '3794b.dat', JUMPER, { x: 60, y: -8, z: 10 }, '3023.dat', { position: { x: 70, y: -16, z: 10 }, rotation: 0 }),
  // a group moved as one (#210): it lands on its lowest parts' studs and keeps its shape
  { ...row('a group of three bricks 2 x 2 moved as one onto a brick 2 x 4', '3001.dat', BRICK, { x: 60, y: -24, z: 0 }, '3003.dat', { position: { x: 60, y: -48, z: 0 }, rotation: 0 }), stack: groupMoves },
  // a finger over the stud inside a wall (#236): the part goes in the gap, never floating beside the wall
  { ...row('a brick 2 x 2 in the gap inside a wall, never floating beside it', '3001.dat', BRICK, { x: 0, y: -24, z: -60 }, '3003.dat', { position: { x: 0, y: -48, z: -60 }, rotation: 0 }), issue: 236, stack: wallGap },
  // a plate pressed over the gap between two wheel holders (#239) goes onto their tops, on the studs of both
  { ...row('a plate 2 x 4 on a wheel holder, and across two with a gap', '4600.dat', HOLDER, { x: 0, y: -10, z: -40 }, '3020.dat', { position: { x: 0, y: -18, z: -40 }, rotation: 0 }), issue: 239, stack: plateOnHolders },
  row('nothing on a tile: no studs on top', '3069b.dat', TILE, { x: -60, y: -8, z: 10 }, '3001.dat', null),
];
