// Hinges and turntables (#165): which parts turn on each other, about which axis and in which steps.
// Pure data and a primitive rule, used by connections.js; tested in node.
//
// Two kinds of joint, both a male and a female connector on the same spot of the joint's axis:
// - "swivel": the axis is vertical; the upper part turns about it in `step` degrees (turntables, the
//   swivel hinge plates and bricks, click hinges whose axis stands upright);
// - "hinge": the axis lies in the part (its X or its Z axis); the part bends about it in steps of 22.5
//   degrees (the 1 x 2 hinge brick and its tops, finger hinge plates).
// A connector with `toward` (from the axis to the part's own body) goes on facing the other part's way
// round (`opposite`): two hinge plates end to end. Without it the parts share their turn (a turntable
// top on its base).
//
// The numbers were read from the parts' files in the LDraw parts library (CC BY 2.0 and CC BY 4.0,
// library.ldraw.org) and are listed in docs/SOURCES.md:
// - the assembled files 3403c01, 3680c01 and 73983 draw base and top at the same place: the joint is at
//   their origin; 61485c01 puts the flat turntable base 8 LDU below its top 60474;
// - 3937 (base) and 3938 / 6134 (tops) turn about X through (0, 10, 0) (their pin cylinders there);
// - the finger hinge plates 4275b (3 fingers) and 4276b (2 fingers) end in fingers rounded about the Z
//   axis through (30, 4, 0) (`2-4cylc.dat` at x = 30), the plate's body towards -x;
// - click hinges: the `clh*.dat` primitives (Click Lock Hinge) mark the finger's axis: single fingers
//   (clh1, clh2, clh3, clh6, clh8) are male, dual fingers (clh4, clh5, clh7) female; only those whose
//   axis stands upright are used here (44301a, 44302a, 60471, 30383, 30389b), in steps of 22.5 degrees;
// - ball joints (#169): a ball and its socket turn freely; here, like a swivel, about the vertical line
//   through the ball in steps of 22.5 degrees, the two parts facing each other. Joint-8 balls and sockets
//   come from their primitives (`joint8ball.dat`, `joint8socket*.dat`: the ball's middle is the
//   primitive's origin); tow balls from the table: the balls of 3184 (0, 4, -28), 3731 (0, 4, -40), 6628
//   (-10, 0, 0) and 2736 (-12, 0, 0) are their sphere primitives' middles (`8-8sphe.dat`, radius 8); the
//   sockets of 3183a (0, 4, -22.5), 3183b (0, 4, -22.25) and 3183c (0, 4, -18.25) have no primitive: their
//   middles are where most points of the files' socket faces lie 8 LDU (the ball's radius) away.

const v = (x, y, z) => ({ x, y, z });
const X = v(1, 0, 0);
const Y = v(0, 1, 0);
const Z = v(0, 0, 1);
const BACK = v(-1, 0, 0);

const swivel = (gender, family, at, step = 15, more = {}) => ({ kind: 'swivel', gender, family, at, axis: Y, step, ...more });
const hinge = (gender, family, at, axis, more = {}) => ({ kind: 'hinge', gender, family, at, axis, step: 22.5, ...more });

const FRONT_BACK = v(0, 0, 1);
const ball = (gender, family, at, toward) => swivel(gender, family, at, 22.5, { toward, opposite: true });

/** Parts with hinge and turntable joints that their files do not mark. */
export const HINGES = Object.freeze({
  '3403.dat': [swivel('F', 'turntable-4', v(0, 0, 0))], // turntable 4 x 4 base and top
  '3404.dat': [swivel('M', 'turntable-4', v(0, 0, 0))],
  '3680.dat': [swivel('F', 'turntable-2', v(0, 0, 0))], // turntable 2 x 2 plate base and top
  '3679.dat': [swivel('M', 'turntable-2', v(0, 0, 0))],
  '61485.dat': [swivel('F', 'turntable-flat-4', v(0, -8, 0))], // flat turntable base 4 x 4 and its top
  '60474.dat': [swivel('M', 'turntable-flat-4', v(0, 0, 0))],
  '2429.dat': [swivel('F', 'swivel-plate-1x4', v(0, 0, 0))], // hinge plate 1 x 4 base and top
  '2430.dat': [swivel('M', 'swivel-plate-1x4', v(0, 0, 0))],
  '3937.dat': [hinge('F', 'hinge-1x2', v(0, 10, 0), X)], // hinge brick 1 x 2 base, its tops
  '3938.dat': [hinge('M', 'hinge-1x2', v(0, 10, 0), X)],
  '6134.dat': [hinge('M', 'hinge-1x2', v(0, 10, 0), X)],
  '4275b.dat': [hinge('F', 'finger-1x2', v(30, 4, 0), Z, { toward: BACK, opposite: true })], // finger hinge plates
  '4276b.dat': [hinge('M', 'finger-1x2', v(30, 4, 0), Z, { toward: BACK, opposite: true })],
  '3184.dat': [ball('M', 'towball', v(0, 4, -28), FRONT_BACK)], // plate 1 x 4 with tow ball
  '3731.dat': [ball('M', 'towball', v(0, 4, -40), FRONT_BACK)], // plate 2 x 2 with tow ball
  '6628.dat': [ball('M', 'towball', v(-10, 0, 0), X)], // Technic pin with tow ball
  '2736.dat': [ball('M', 'towball', v(-12, 0, 0), X)], // Technic axle with tow ball
  '3183a.dat': [ball('F', 'towball', v(0, 4, -22.5), FRONT_BACK)], // plates 1 x 4 with tow ball socket
  '3183b.dat': [ball('F', 'towball', v(0, 4, -22.25), FRONT_BACK)],
  '3183c.dat': [ball('F', 'towball', v(0, 4, -18.25), FRONT_BACK)],
});

const SINGLE = new Set([1, 2, 3, 6, 8]);
const DUAL = new Set([4, 5, 7]);

/** The kind of a click hinge primitive's name: 'M' (single finger), 'F' (dual finger) or null. */
export function clickHinge(name) {
  const m = /^clh(\d+)\.dat$/.exec(name);
  if (!m) return null;
  const n = Number(m[1]);
  return SINGLE.has(n) ? 'M' : DUAL.has(n) ? 'F' : null;
}

/**
 * A click hinge joint from a `clh*.dat` primitive at `at` with its axis `axis` (in the part's
 * coordinates), or null when its axis does not stand upright: it turns about that vertical line in
 * steps of 22.5 degrees, facing the other part's way round.
 */
export function clickJoint(gender, at, axis) {
  if (Math.abs(axis.y) < 0.99 * Math.hypot(axis.x, axis.y, axis.z)) return null;
  const out = Math.hypot(at.x, at.z);
  const toward = out > 0.5 ? v(Math.round((-at.x / out) * 1000) / 1000 + 0, 0, Math.round((-at.z / out) * 1000) / 1000 + 0) : undefined;
  return swivel(gender, 'click', at, 22.5, { ...(toward ? { toward, opposite: true } : {}) });
}

/**
 * A Joint-8 ball or socket from its primitive (#169): `gender` 'M' for the ball, 'F' for a socket, at the
 * ball's middle; it faces away from the part's origin (towards the part's body), or turns freely
 * without a direction when it sits on the origin.
 */
export function ballJoint(gender, at) {
  const out = Math.hypot(at.x, at.z);
  const toward = out > 0.5 ? v(Math.round((-at.x / out) * 1000) / 1000 + 0, 0, Math.round((-at.z / out) * 1000) / 1000 + 0) : undefined;
  return swivel(gender, 'joint8', at, 22.5, toward ? { toward, opposite: true } : {});
}

/** The next angle of a joint after one more step: a swivel turns on round; a hinge bends up to 90 degrees each way. */
export function nextAngle(kind, angle, step) {
  if (kind === 'swivel') return ((angle + step) % 360 + 360) % 360;
  const next = angle + step;
  return next > 90 + 1e-9 ? -90 : next;
}
