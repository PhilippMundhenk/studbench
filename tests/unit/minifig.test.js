// Minifigure joints (#162): legs in the hips, hips under the torso, arms on the shoulders, hands on the
// arms, the head on the neck, hair and hats on the head and tools in a hand; printed parts like their
// mould, shortcuts like their parts; the stability check counts the joints.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connectionPlacement, connectorsFromLdraw, connectorsOf, fits, isFigure, jointsOf, placedConnectors } from '../../public/js/connections.js';
import { FIGURE, FIG_RADIUS, GRIPS, figureConnectors, figureFromPrimitives, handClips, mouldOf, slotFits } from '../../public/js/minifig.js';
import { checkStability } from '../../public/js/stability.js';

const I = '1 0 0 0 1 0 0 0 1';
// hand-written stand-ins for the files' lines that matter: the primitives and the shortcuts' parts
const HIPS_TEXT = `0 Minifig Hips\n1 16 10 0 0 ${I} hipstud.dat\n1 16 -10 0 0 -1 0 0 0 1 0 0 0 -1 hipstud.dat`;
const ARM_TEXT = `0 Minifig Arm\n1 16 0 0 0 ${I} knob1.dat`;
const HAIR_TEXT = '0 Minifig Hair\n1 16 0 -4 0 1 0 0 0 -1 0 0 0 -1 stud4.dat';
const LEGS = `0 Minifig Hips and Legs\n1 16 0 0 0 ${I} 3815b.dat\n1 16 0 12 0 ${I} 3816c.dat\n1 16 0 12 0 ${I} 3817c.dat`;
const TORSO_WITH_ARMS = [
  '0 Minifig Torso with Arms and Yellow Hands',
  `1 16 0 0 0 ${I} 973p1f.dat`,
  '1 16 -15.552 9 0 0.985 -0.17 0 0.17 0.985 0 0 0 1 3818.dat',
  '1 16 15.552 9 0 0.985 0.17 0 -0.17 0.985 0 0 0 1 3819.dat',
  '1 14 -23.69 26.774 -9.898 0.985 -0.12 0.12 0.17 0.696 -0.696 0 0.707 0.707 3820.dat',
  '1 14 23.69 26.774 -9.898 0.985 0.12 -0.12 -0.17 0.696 -0.696 0 0.707 0.707 3820.dat',
].join('\n');

const slots = (list) => list.map((c) => `${c.gender} ${c.slot} ${c.at.x} ${c.at.y} ${c.at.z}`);
const down = (at, dx = 4) => ({ origin: { x: at.x + dx, y: at.y - 300, z: at.z }, dir: { x: 0, y: 1, z: 0 } });
const placed = (id, part, text, position, rotation = 0) => ({ id, part, position, rotation, connectors: placedConnectors(connectorsOf(part, text, new Map()), { position, rotation }) });

/** Puts `part` on the joint `slot` of the parts so far, by a pointer straight above it. */
function attach(parts, part, slot, text = '', rotation = 0) {
  const t = parts.flatMap((p) => p.connectors).find((c) => c.slot === slot);
  const found = connectionPlacement({ own: connectorsOf(part, text, new Map()), rotation, targets: parts, ray: down(t.at) });
  assert.ok(found, `${part} goes on ${slot}`);
  const next = placed(parts.length + 1, part, text, found.position, found.rotation);
  return { found, next };
}

test('the table: torso, hips, legs, arms, hand, heads and tools, read from the LDraw files', () => {
  assert.deepEqual(slots(FIGURE['973.dat']), ['F neck 0 0 0', 'F hips 0 32 0', 'F shoulder-right -15.552 9 0', 'F shoulder-left 15.552 9 0']);
  assert.deepEqual(slots(FIGURE['3815b.dat']), ['M hips 0 0 0', 'F leg-right 0 12 0', 'F leg-left 0 12 0']);
  assert.deepEqual(slots(FIGURE['3818.dat']), ['M shoulder-right 0 0 0', 'F hand -4.994 18.891 -9.898']);
  assert.deepEqual(slots(FIGURE['3819.dat']), ['M shoulder-left 0 0 0', 'F hand 4.994 18.891 -9.898']);
  assert.deepEqual(slots(FIGURE['3820.dat']), ['M hand 0 0 0', 'F grip 0 -0.823 -9.895']);
  assert.deepEqual(slots(FIGURE['3626c.dat']), ['M neck 0 24 0', 'F hat 0 0 0']);
  for (const [part, at] of Object.entries(GRIPS)) assert.deepEqual(FIGURE[part], [{ kind: 'fig', gender: 'M', slot: 'grip', at, axis: { x: 0, y: 1, z: 0 }, toward: { x: 0, y: 0, z: -1 } }], part);
  assert.ok(FIG_RADIUS >= 24);
});

test('printed parts follow their mould; other parts have none', () => {
  assert.equal(mouldOf('3626cp01.dat'), '3626c.dat');
  assert.equal(mouldOf('973P1F.DAT'), '973.dat');
  assert.equal(mouldOf('3815bpc2g.dat'), '3815b.dat');
  assert.equal(mouldOf('parts\\3820.dat'), '3820.dat');
  assert.equal(mouldOf('16000p00.dat'), '16000.dat');
  assert.equal(mouldOf('3001.dat'), null);
  assert.equal(mouldOf('3001p11.dat'), null);
  assert.deepEqual(slots(figureConnectors('3626cp01.dat')), slots(FIGURE['3626c.dat']));
  assert.deepEqual(figureConnectors('3001.dat', '1 16 0 0 0 1 0 0 0 1 0 0 0 1 stud.dat'), []);
});

test('a right arm fits only the right shoulder; an arm of unknown side either', () => {
  assert.equal(slotFits('shoulder-right', 'shoulder-right'), true);
  assert.equal(slotFits('shoulder-right', 'shoulder-left'), false);
  assert.equal(slotFits('shoulder', 'shoulder-left'), true);
  assert.equal(slotFits('shoulder-right', 'shoulder'), true);
  assert.equal(slotFits('shoulder', 'neck'), false);
  assert.equal(slotFits('hand', 'grip'), false);
  const [arm] = FIGURE['3818.dat'];
  assert.equal(fits(arm, FIGURE['973.dat'][2]), true);
  assert.equal(fits(arm, FIGURE['973.dat'][3]), false);
  assert.equal(fits(arm, { kind: 'round', gender: 'F' }), false);
  assert.equal(fits({ kind: 'round', gender: 'M' }, FIGURE['973.dat'][0]), false);
  assert.equal(fits(arm, arm), false);
});

test('shortcuts get the joints of their parts, without the ones they join themselves', () => {
  assert.deepEqual(slots(figureConnectors('73200b-f1.dat', LEGS)), ['M hips 0 0 0']);
  // the torso's neck and hips stay, its shoulders hold its own arms, the arms its hands: the grips stay
  const torso = figureConnectors('76382p00.dat', TORSO_WITH_ARMS);
  assert.deepEqual(slots(torso).slice(0, 2), ['F neck 0 0 0', 'F hips 0 32 0']);
  assert.deepEqual(torso.slice(2).map((c) => c.slot), ['grip', 'grip']);
  assert.deepEqual(torso[2].at, { x: -24.779, y: 33.088, z: -17.476 });
  assert.deepEqual(torso[3].at, { x: 24.779, y: 33.088, z: -17.476 });
  assert.ok(torso[2].toward.z < -0.5, 'the hand faces forwards, tilted');
  // lines that are no part references are left alone
  assert.deepEqual(figureConnectors('x.dat', '1 16 a 0 0 1 0 0 0 1 0 0 0 1 973.dat\n1 16 0 0\n0 // 973.dat\n2 24 0 0 0 1 1 1'), []);
  assert.deepEqual(figureConnectors('x.dat', null), []);
});

test('primitives: hip studs, an arm knob and the tube under hair and hats', () => {
  assert.deepEqual(slots(connectorsFromLdraw(HIPS_TEXT)), ['M hips 0 0 0']);
  assert.deepEqual(slots(connectorsFromLdraw(ARM_TEXT)), ['M shoulder 0 0 0']);
  assert.deepEqual(slots(connectorsFromLdraw(HAIR_TEXT)), ['M hat 0 0 0']);
  // in a sub-file, as the library draws them
  const files = new Map([['s/3815bs01.dat', HIPS_TEXT]]);
  assert.deepEqual(slots(connectorsFromLdraw(`1 16 0 0 0 ${I} s\\3815bs01.dat`, files)), ['M hips 0 0 0']);
  // not a figure: hip studs that are no pair, two knobs (a figure with both arms), a tube upright or elsewhere
  assert.deepEqual(figureFromPrimitives({ hips: [{ x: 10, y: 0, z: 0 }] }), []);
  assert.deepEqual(figureFromPrimitives({ hips: [{ x: 10, y: 0, z: 0 }, { x: -10, y: 4, z: 0 }] }), []);
  assert.deepEqual(figureFromPrimitives({ hips: [{ x: 10, y: 0, z: 0 }, { x: -10, y: 0, z: 3 }] }), []);
  assert.deepEqual(figureFromPrimitives({ hips: [{ x: 10, y: 0, z: 0 }, { x: 40, y: 0, z: 0 }] }), []);
  assert.deepEqual(figureFromPrimitives({ knobs: [{ x: 0, y: 0, z: 0 }, { x: 30, y: 0, z: 0 }] }), []);
  assert.deepEqual(figureFromPrimitives({ tubes: [{ at: { x: 0, y: -4, z: 0 }, axis: { x: 0, y: 1, z: 0 } }] }), []);
  assert.deepEqual(figureFromPrimitives({ tubes: [{ at: { x: 10, y: 20, z: 0 }, axis: { x: 0, y: -1, z: 0 } }] }), []);
  assert.deepEqual(figureFromPrimitives({ tubes: [{ at: { x: 0, y: -4, z: 0 }, axis: { x: 0, y: -1, z: 0 } }, { at: { x: 0, y: 20, z: 0 }, axis: { x: 0, y: 1, z: 0 } }] }), []);
  assert.deepEqual(figureFromPrimitives({}), []);
});

test('connectorsOf: the table wins over the primitives; a part with Technic holes keeps them', () => {
  // 3818's file has the knob: the table gives the side and the hand socket
  assert.deepEqual(slots(connectorsOf('3818.dat', ARM_TEXT, new Map())), slots(FIGURE['3818.dat']));
  // an arm the table does not know: the knob alone, either side
  assert.deepEqual(slots(connectorsOf('99999.dat', ARM_TEXT, new Map())), ['M shoulder 0 0 0']);
  const both = connectorsOf('x.dat', `1 16 0 0 0 ${I} connhole.dat\n1 16 0 -4 0 1 0 0 0 -1 0 0 0 -1 stud4.dat`, new Map());
  assert.deepEqual(both.map((c) => c.kind), ['round', 'fig']);
  assert.equal(isFigure(both), true);
  assert.equal(isFigure(connectorsOf('3673.dat', '', new Map())), false);
});

test('a whole figure, joint by joint: legs, torso, arms, hands, head, hair, a tool; all held', () => {
  // the parts each go on where LDraw puts them, also when the figure is turned
  for (const rotation of [0, 1]) {
    const legs = placed(1, '3815b.dat', '', { x: 0, y: -40, z: 0 }, rotation);
    const parts = [legs];
    const add = (part, slot, want, text = '') => {
      const { found, next } = attach(parts, part, slot, text);
      assert.deepEqual(found.position, want, `${part} (turn ${rotation})`);
      assert.equal(found.rotation, rotation, `${part} faces the figure's way`);
      parts.push(next);
      return next;
    };
    const turn = (p) => (rotation ? { x: p.z, y: p.y, z: -p.x } : p);
    const at = (p) => { const q = turn(p); return { x: q.x + 0, y: q.y - 40, z: q.z + 0 }; };
    add('3816c.dat', 'leg-right', at({ x: 0, y: 12, z: 0 }));
    add('3817c.dat', 'leg-left', at({ x: 0, y: 12, z: 0 }));
    add('973p1f.dat', 'hips', at({ x: 0, y: -32, z: 0 }));
    add('3818.dat', 'shoulder-right', at({ x: -15.552, y: -23, z: 0 }));
    add('3819.dat', 'shoulder-left', at({ x: 15.552, y: -23, z: 0 }));
    const hand = add('3820.dat', 'hand', at({ x: -20.546, y: -4.109, z: -9.898 }));
    add('3626cp01.dat', 'neck', at({ x: 0, y: -56, z: 0 }));
    add('3901.dat', 'hat', at({ x: 0, y: -56, z: 0 }), HAIR_TEXT);
    add('3837.dat', 'grip', at({ x: -20.546, y: -34.932, z: -19.793 }));
    assert.equal(parts.length, 10);
    // every part is joined to the one it went on
    const joints = jointsOf(parts);
    assert.deepEqual(joints.map((j) => `${j.a}-${j.b}`).sort(), ['1-2', '1-3', '1-4', '4-5', '4-6', '5-7', '4-8', '8-9', '7-10'].sort());
    assert.ok(hand.connectors.some((c) => c.slot === 'grip'));
    // the stability check: only the legs stand on the plate (their box reaches y = 0), the rest is held
    const sizes = { '3815b.dat': { w: 2, d: 1, h: 40 } };
    const sizeOf = (part) => sizes[part] ?? { w: 1, d: 1, h: 8 };
    assert.deepEqual(checkStability(parts, sizeOf).floating, [2, 3, 4, 5, 6, 7, 8, 9, 10]);
    assert.deepEqual(checkStability(parts, sizeOf, joints), { floating: [], weak: [] });
  }
});

test('a figure part goes on only facing the figure; far from a joint or on the wrong one it does not', () => {
  const torso = placed(1, '973.dat', '', { x: 0, y: -72, z: 0 }, 2);
  const head = connectorsOf('3626c.dat', '', new Map());
  const neck = torso.connectors.find((c) => c.slot === 'neck');
  // asked for turn 0, it is turned like the torso (two quarter turns)
  assert.equal(connectionPlacement({ own: head, rotation: 0, targets: [torso], ray: down(neck.at) }).rotation, 2);
  // a pointer beyond the reach of every joint
  assert.equal(connectionPlacement({ own: head, targets: [torso], ray: down(neck.at, FIG_RADIUS + 20) }), null);
  // a tool has no joint on a torso
  assert.equal(connectionPlacement({ own: connectorsOf('3837.dat', '', new Map()), targets: [torso], ray: down(neck.at) }), null);
  // a shortcut's tilted hand takes a tool, upright
  const body = placed(1, '76382p00.dat', TORSO_WITH_ARMS, { x: 0, y: -72, z: 0 });
  const grip = body.connectors.find((c) => c.slot === 'grip');
  const tool = connectionPlacement({ own: connectorsOf('3959.dat', '', new Map()), targets: [body], ray: down(grip.at) });
  assert.deepEqual(tool.position, { x: -24.779, y: -48.912, z: -17.476 });
  assert.equal(tool.rotation, 0);
  assert.deepEqual(jointsOf([body, placed(2, '3959.dat', '', tool.position)]), [{ a: 1, b: 2 }]);
});

test('joints are found when the two places round to different whole numbers', () => {
  const female = { id: 1, connectors: [{ kind: 'fig', gender: 'F', slot: 'hat', at: { x: 10.4999, y: 0.5001, z: -3.5 }, axis: { x: 0, y: 1, z: 0 }, toward: { x: 0, y: 0, z: -1 } }] };
  const male = { id: 2, connectors: [{ kind: 'fig', gender: 'M', slot: 'hat', at: { x: 10.5001, y: 0.4999, z: -3.5 }, axis: { x: 0, y: 1, z: 0 }, toward: { x: 0, y: 0, z: -1 } }] };
  assert.deepEqual(jointsOf([female, male]), [{ a: 1, b: 2 }]);
  const far = { id: 3, connectors: [{ ...male.connectors[0], at: { x: 12, y: 0.5, z: -3.5 } }] };
  assert.deepEqual(jointsOf([female, far]), []);
});

test('a hand\'s grip also holds a plain bar: a clip where a tool\'s handle goes, upright (#220)', () => {
  const clips = connectorsOf('3820.dat', '', new Map()).filter((c) => c.kind === 'clip');
  assert.deepEqual(clips, [{ kind: 'clip', gender: 'F', at: { x: 0, y: -0.823, z: -9.895 }, axis: { x: 0, y: 1, z: 0 }, hand: true }]);
  // printed hands follow their mould; a torso without hands has none
  assert.equal(connectorsOf('3820p01.dat', '', new Map()).filter((c) => c.kind === 'clip').length, 1);
  assert.deepEqual(handClips(FIGURE['973.dat']), []);
  // the hands a shortcut tilts hold tools only: no quarter turn lines a bar up with them
  assert.deepEqual(handClips(figureConnectors('76382.dat', TORSO_WITH_ARMS)), []);
});
