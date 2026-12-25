// The snap matrix's rows for side studs (#166): a part on its side, a stud hole on a stud that points
// sideways. Hand-written stand-ins built from the same primitives as the library's files.
import { onSideStud, placedSideStuds, sideJoints, studsFromLdraw } from '../../../public/js/studs.js';

const FRONT = '1 0 0 0 0 -1 0 1 0'; // a stud turned to point to the front (-z)
const BRICK = `0 Brick 1 x 1 with Stud on 1 Side\n1 16 0 0 0 1 0 0 0 1 0 0 0 1 stud.dat\n1 16 0 10 -10 ${FRONT} stud.dat`; // 87087
const HEADLIGHT = `0 Brick 1 x 1 with Headlight\n1 16 0 0 0 1 0 0 0 1 0 0 0 1 stud.dat\n1 16 0 10 -6 ${FRONT} stud2.dat`; // 4070
const SIZES = { '87087.dat': { w: 1, d: 1, h: 24 }, '4070.dat': { w: 1, d: 1, h: 24 }, '3070b.dat': { w: 1, d: 1, h: 8 }, '3023.dat': { w: 2, d: 1, h: 8 } };
const TEXTS = { '87087.dat': BRICK, '4070.dat': HEADLIGHT };
const sideOf = (part) => studsFromLdraw(TEXTS[part] ?? '').side;

/** The side studs of the female in the model. */
const studsOf = (female) => placedSideStuds(sideOf(female.part), female);
/** The app's placer for side studs (editor sideStudResult): the stud nearest the pointer's ray, a hole on it. */
function onSide(female) {
  return (own, targets, ray, { roll = 0 } = {}) => {
    const near = (s) => Math.hypot(s.x - ray.origin.x, s.z - ray.origin.z); // the ray comes straight down
    const stud = studsOf(female).filter((s) => near(s) <= 16).sort((a, b) => near(a) - near(b))[0];
    if (!stud || !own.size) return null;
    return { ...onSideStud(stud, own.size, roll, stud), swing: 0, target: 1 };
  };
}
const row = (id, femalePart, malePart, fit, turned) => {
  const female = { id: 1, part: femalePart, position: { x: 10, y: -24, z: 10 }, rotation: 0 };
  const placer = onSide(female);
  return {
    family: 'side studs', id, issue: 166, source: 'primitives',
    female: { part: femalePart, text: TEXTS[femalePart], position: female.position },
    male: { part: malePart },
    targetAt: () => studsOf(female)[0],
    // the runner gives the male's connectors as `own`; side studs need its size
    place: (own, targets, ray, options) => placer({ size: SIZES[malePart] }, targets, ray, options),
    joints: (list, parts) => sideJoints(parts, (p) => (p === femalePart ? sideOf(p) : []), (p) => SIZES[p]),
    fit, turn: { options: { roll: 1 }, expect: turned },
    wrong: [], // a side stud takes any part's stud hole; what cannot go there is a part with none (no size)
    range: { inside: 10, outside: 30 }, sizes: SIZES,
  };
};

export const SIDE_STUD_ROWS = [
  row('a tile on a brick\'s side stud', '87087.dat', '3070b.dat',
    { position: { x: 10, y: -14, z: -8 }, rotation: 0, swing: 0, tilt: 2 }, { position: { x: 10, y: -14, z: -8 }, rotation: 0, swing: 0, tilt: 3 }),
  row('a plate 1 x 2 on a headlight brick', '4070.dat', '3023.dat',
    { position: { x: 20, y: -14, z: -4 }, rotation: 0, swing: 0, tilt: 2 }, { position: { x: 10, y: -4, z: -4 }, rotation: 0, swing: 0, tilt: 3 }),
];
