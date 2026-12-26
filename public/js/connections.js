// Connections beyond studs (#45): Technic pins and axles in holes, and hinges. Pure, tested in node.
//
// A connector is { kind, gender, at, axis } in a part's own LDraw coordinates: `kind` is "round"
// (a pin or a round Technic hole), "axle" or "hinge"; `gender` "M" (pin, axle, hinge top) or "F"
// (hole, hinge base); `at` the centre of one stud length (20 LDU) of it; `axis` the direction it
// runs in (either way). A pin of two studs length has two male connectors, one per half.
//
// Where the connectors come from, in this order:
// 1. LDraw connection data in the part's file and its sub-parts: LDCad's `0 !LDCAD SNAP_CYL` meta
//    lines (in parts from LDCad's shadow library), and the Technic hole primitives `connhole.dat`,
//    `beamhole.dat` (a hole through 20 LDU, centred on the primitive) and `peghole.dat` (one end of a
//    hole; two ends on one line are one hole). These are the primitives LDraw parts are built from.
// 2. Otherwise a small table (CURATED) for common parts whose files carry no such data: pins, axles,
//    Technic plates with holes and the 1 x 2 hinge brick. Its numbers were read from the parts' files
//    in the LDraw parts library (CC BY 2.0 and CC BY 4.0, library.ldraw.org): pins and axles lie along X centred on
//    the origin, 20 LDU per stud; the plates' holes are vertical, between the stud pairs, 4 LDU below
//    the top; hinge base 3937 and hinge top 3938 turn about the X axis at (0, 10, 0), so the top
//    goes on at the base's own place.
//
// 3. Wheels (#160): wheel holder pins (`wpin*.dat`, male, kind "wheel"), notched wheel hubs
//    (`wpinhole.dat`, `wpinhol2.dat`) and Technic axle holes (the hole surfaces `axlehole.dat`,
//    `axlehol4..7.dat`, `axl2hole.dat`, `axl3hole.dat`, `axl4hole.dat`; the edge and perimeter
//    primitives axles are drawn with are left out) come from the files; hubs of common rims without
//    them, tyres on rims and train wheels on bogies from the table WHEELS below.
// 4. Doors, window panes, shutters, sashes and glass in their frames (#153): a table (PIVOTS) of
//    "pivot" connectors, one per hinge line (the door's two pins at the top and bottom of its hinge
//    edge, the frame's two pin holes). See PIVOTS below for the parts and where the numbers come from.
// 5. Minifigures (#162): the body joints by LDraw's fixed Minifig offsets, hip studs (`hipstud.dat`),
//    arm knobs (`knob1.dat`) and the tube under hair and hats from the files, tools in hands; see
//    minifig.js.
// 6. Hinges and turntables (#165): "swivel" joints (a vertical axis: turntables, swivel plates, click
//    hinges standing up, from the `clh*` primitives or hinges.js) and "hinge" joints (an axis in the part:
//    the hinge brick 1 x 2 and its tops, finger hinge plates); Turn steps their angle. See hinges.js.
//
// Snapping: when a part with connectors is placed or moved near a connector of a part in the model
// that fits (a pin or an axle into a round hole, an axle into an axle hole, a hinge top onto a hinge
// base, a rim onto a wheel pin, a tyre onto its rim, a door into its frame), the two connectors are put on each other with their axes in line.
// Parts turn by quarter turns about the vertical axis, so a connector fits when that makes the axes
// parallel; a door, a tyre and a train wheel also have to face the way their seat says (`toward`),
// and a door may swing open by 45 or 90
// degrees about its hinge (`swing` steps 0, 1, 2) towards the frame's open side (`open`).
import { rotationMatrix, normalizeRotation, turnOf } from './model.js';
import { FIG_RADIUS, figureConnectors, figureFromPrimitives, handClips, slotFits } from './minifig.js';
import { HINGES, ballJoint, clickHinge, clickJoint, nextAngle } from './hinges.js';
import { BARS, clipOf } from './bars.js';

const EPS = 0.01;
export const SEGMENT = 20;

/**
 * The families of connections (#201): each with the connector kinds it uses and its issue. The snap test
 * matrix (tests/unit/snap-matrix.js) has rows for every family, docs/CONNECTIONS.md lists them, and a
 * test fails when a family or a kind has no rows.
 */
export const FAMILIES = Object.freeze([
  { name: 'studs', kinds: [], issue: 161, how: 'stud and tube primitives (studs.js); the box for unreadable files' },
  { name: 'side studs', kinds: [], issue: 166, how: 'stud primitives pointing sideways (studs.js)' },
  { name: 'Technic', kinds: ['round', 'axle', 'gear'], issue: 168, how: 'hole, pin, axle and tooth primitives; a table for parts without them' },
  { name: 'hinges', kinds: ['hinge', 'swivel'], issue: 165, how: 'click hinge primitives; a table (hinges.js)' },
  { name: 'ball joints', kinds: ['swivel'], issue: 169, how: 'Joint-8 primitives; a table for tow balls (hinges.js)' },
  { name: 'bars and clips', kinds: ['bar', 'clip'], issue: 167, how: 'clip primitives; a table for bars (bars.js)' },
  { name: 'doors and windows', kinds: ['pivot'], issue: 153, how: 'a table (PIVOTS)' },
  { name: 'wheels', kinds: ['wheel', 'tyre', 'train'], issue: 160, how: 'wheel pin and hub primitives; tables for rims, tyres and train wheels' },
  { name: 'minifigures', kinds: ['fig'], issue: 162, how: 'hip stud, arm knob and tube primitives; a table of Minifig offsets (minifig.js)' },
]);

const v = (x, y, z) => ({ x, y, z });
const add = (a, b) => v(a.x + b.x, a.y + b.y, a.z + b.z);
const sub = (a, b) => v(a.x - b.x, a.y - b.y, a.z - b.z);
const scale = (a, s) => v(a.x * s, a.y * s, a.z * s);
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a, b) => v(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
const length = (a) => Math.sqrt(dot(a, a));
const unit = (a) => scale(a, 1 / (length(a) || 1));
const round = (n) => Math.round(n * 1000) / 1000 + 0;
const tidy = (a) => v(round(a.x), round(a.y), round(a.z));
/** A matrix (a..i, row by row) times a vector. */
const apply = (m, p) => v(m[0] * p.x + m[1] * p.y + m[2] * p.z, m[3] * p.x + m[4] * p.y + m[5] * p.z, m[6] * p.x + m[7] * p.y + m[8] * p.z);
const multiply = (a, b) => {
  const out = [];
  for (let r = 0; r < 3; r += 1) for (let c = 0; c < 3; c += 1) out.push(a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]);
  return out;
};
const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1];

const X = v(1, 0, 0);
const Y = v(0, 1, 0);
/** Connectors along an axis through `centre`, one per stud of `studs`. */
function along(kind, gender, studs, axis = X, centre = v(0, 0, 0)) {
  return Array.from({ length: studs }, (_, i) => ({ kind, gender, at: tidy(add(centre, scale(axis, (i - (studs - 1) / 2) * SEGMENT))), axis }));
}
const holesAt = (xs, y) => xs.map((x) => ({ kind: 'round', gender: 'F', at: v(x, y, 0), axis: Y }));

/** Common parts without connection data in their files (see the top of this file for the source). */
export const CURATED = Object.freeze({
  '3673.dat': along('round', 'M', 2), // Technic pin
  '2780.dat': along('round', 'M', 2), // Technic pin with friction
  '3704.dat': along('axle', 'M', 2), // Technic axles 2 to 8
  '4519.dat': along('axle', 'M', 3),
  '3705.dat': along('axle', 'M', 4),
  '32073.dat': along('axle', 'M', 5),
  '3706.dat': along('axle', 'M', 6),
  '44294.dat': along('axle', 'M', 7),
  '3707.dat': along('axle', 'M', 8),
  '87083.dat': along('axle', 'M', 4), // Technic axle 4 with stop: one end face, the stop at x = 40 (#168)
  '2736.dat': along('axle', 'M', 1, X, v(7.5, 0, 0)), // Technic axle towball: 20 LDU of axle from x = 17.5 (#168)
  '3709b.dat': holesAt([-20, 0, 20], 4), // Technic plate 2 x 4 with holes
  '3738.dat': holesAt([-60, -40, -20, 0, 20, 40, 60], 4), // Technic plate 2 x 8 with holes
});

// ---- doors and windows in their frames (#153) ----
// A pivot connector: { kind: 'pivot', gender, family, at, axis, toward, open?, swings?, span? }. The
// male one is on the door (or pane, shutter, sash, glass): `at` the middle of its hinge line, `toward`
// the direction from the hinge to the door's body. The female one is on the frame: `at` the middle
// between its two pin holes, `toward` the direction into the frame's opening (where the closed door's
// body goes), `open` the side the door swings to (the other side is the frame's stop), `span` half
// the hinge line's length (the pointer may be anywhere along it). Only the same `family` fits.
// Glass, sashes and garage doors have no `swings`: they sit fixed in the frame.
//
// The numbers were read from the parts' files in the LDraw parts library (CC BY 2.0 and CC BY 4.0,
// library.ldraw.org), the hole and pin primitives first:
// - door frames 1 x 4 x 6 60596: pin holes (4-4cyli, r 2.5) at x = -32 and 32, z = 5, top y 0..4 and
//   bottom y 136..140; the jambs are deeper on the -z side (the stop), so the door opens to +z.
//   Its doors 60616a/b, 60621, 60623, 5032, 79730, 92589 and 60797c01..c04 have their hinge pins on
//   the origin's vertical line, y 2..8 and 132..138, the body along +x: middle y 70.
// - door frame 1 x 4 x 6 type 1 30179: holes (4-4cyli, r 2) at x = -32 and 32, z = -6 and 6 (the door
//   hangs in front or behind), y 0..4 and 136..144. Its doors 30178c01..c05: pins (bump5000) at y 0 and
//   132, body along -z: middle y 66, 4 below the frame's top.
// - window 1 x 4 x 3 3853: pane holes (4-4cyli, r 2) at x = -34 and 34, z = -4 and 4, y 0..4 and
//   64..68; shutter holes (bump5000) in the tabs at x = -40 and 40, z = -12, y 4 and 64; panes 3854
//   (pins at y 0 and 60) and shutters 3856 (pins at y 4 and 64) along -z; glass 3855a/b centred.
// - window 1 x 4 x 3 60594: hinge sockets (box3u4a) at x = -36 and 36, z = 3.5, top y 0..10 and bottom
//   60..70; panes 60607 and 60608 (pins, bump5000, at y 0 and 60, body along -z) hang there, or the
//   sash 60603 / 86210 with its pins (bump5000) along x at its own y 0.
// - window 1 x 2 x 3 60593: the rebate the pane sits in is x -17..17, z -10..-2.5, y 3..64 (its file
//   has no hole primitives there); a pane 60607 / 60608 hangs at x = -15 or 15, z = -6.25, opening to
//   -z. Glass 60602 (1 x 2 x 3) and 60601 / 86209 (1 x 2 x 2, frame 60592) are drawn in the frame's
//   own coordinates: they go on at the frame's place.
// - garage door frame 821c: pin holes (4-4cylo, r 2) at x = -17.5, y = 33.5, z = -58 and 58, along z;
//   garage doors 822ac01, 822bc01, 822bc02, 822cc01, 822dc01 and 822dc01p01 have their pins on the z
//   axis through their origin. Roller doors slide in grooves and have no pins: they are not here.
const Z = v(0, 0, 1);
const NX = v(-1, 0, 0);
const NZ = v(0, 0, -1);
const pivot = (gender, family, at, toward, more = {}) => ({ kind: 'pivot', gender, family, at, axis: Y, toward, ...more });
/**
 * The two hinge sides of a frame, mirrored in x: { x, y, z } is the left one. A door's or a pane's
 * opening (#214) is `width` wide between them: a pointer anywhere in it finds the frame.
 */
const sides = (family, x, y, z, open, span) => {
  const width = /^(door|pane)/.test(family) ? 2 * x : undefined;
  return [
    pivot('F', family, v(-x, y, z), X, { open, span, ...(width ? { width } : {}) }),
    pivot('F', family, v(x, y, z), NX, { open, span, ...(width ? { width } : {}) }),
  ];
};
const DOOR = [pivot('M', 'door', v(0, 70, 0), X, { swings: true })];
const DOOR_T1 = [pivot('M', 'door-t1', v(0, 66, 0), NZ, { swings: true })];
const PANE = [pivot('M', 'pane', v(0, 30, 0), NZ, { swings: true })];
const PANE_3853 = [pivot('M', 'pane-3853', v(0, 30, 0), NZ, { swings: true })];
const GARAGE_DOOR = [pivot('M', 'garage', v(0, 0, 0), X, { axis: Z })];
const fixed = (family, at) => [pivot('M', family, at, X)];

export const PIVOTS = Object.freeze({
  '60596.dat': sides('door', 32, 70, 5, Z, 68),
  '30179.dat': [...sides('door-t1', 32, 70, -6, NZ, 70), ...sides('door-t1', 32, 70, 6, Z, 70)],
  ...Object.fromEntries(['60616a', '60616b', '60621', '60623', '5032', '79730', '92589', '60797c01', '60797c02', '60797c03', '60797c04']
    .map((n) => [`${n}.dat`, DOOR])),
  ...Object.fromEntries(['30178c01', '30178c02', '30178c03', '30178c04', '30178c05'].map((n) => [`${n}.dat`, DOOR_T1])),
  '3853.dat': [
    ...sides('pane-3853', 34, 34, -4, NZ, 34), ...sides('pane-3853', 34, 34, 4, Z, 34),
    ...sides('shutter', 40, 34, -12, NZ, 34), pivot('F', 'glass-3853', v(0, 34, 0), X),
  ],
  '3854.dat': PANE_3853,
  '3856.dat': [pivot('M', 'shutter', v(0, 34, 0), NZ, { swings: true })],
  '3855a.dat': fixed('glass-3853', v(0, 0, 0)),
  '3855b.dat': fixed('glass-3853', v(0, 0, 0)),
  '60594.dat': [...sides('pane', 36, 35, 3.5, Z, 35), pivot('F', 'sash', v(0, 5, 3.5), X)],
  '60593.dat': [...sides('pane', 15, 33.5, -6.25, NZ, 31), pivot('F', 'glass-123', v(0, 33.5, -5), X)],
  '60607.dat': PANE,
  '60608.dat': PANE,
  '60603.dat': fixed('sash', v(0, 0, 0)),
  '86210.dat': fixed('sash', v(0, 0, 0)),
  '60602.dat': fixed('glass-123', v(0, 33.5, -5)),
  '60592.dat': [pivot('F', 'glass-122', v(0, 21.5, -5), X)],
  '60601.dat': fixed('glass-122', v(0, 21.5, -5)),
  '86209.dat': fixed('glass-122', v(0, 21.5, -5)),
  '821c.dat': [pivot('F', 'garage', v(-17.5, 33.5, 0), X, { axis: Z, span: 58 })],
  ...Object.fromEntries(['822ac01', '822bc01', '822bc02', '822cc01', '822dc01', '822dc01p01'].map((n) => [`${n}.dat`, GARAGE_DOOR])),
});

/** True when a part hangs in a frame (a door, pane, shutter, sash, glass): it needs one to be placed. */
export const needsFrame = (list) => list.some((c) => c.kind === 'pivot' && c.gender === 'M');
/** True when a part is in the PIVOTS or HINGES table (its box is measured exactly: its origin is a hinge). */
export const hinged = (part) => Object.hasOwn(PIVOTS, String(part).toLowerCase()) || Object.hasOwn(HINGES, String(part).toLowerCase());

/** The sub-parts (`s\...`) a part file refers to, for the caller to read. */
export function subpartNames(text) {
  const names = new Set();
  for (const line of String(text ?? '').split(/\r\n|\r|\n/)) {
    const f = line.trim().split(/\s+/);
    if (f[0] === '1' && f.length >= 15 && /^s[\\/]/i.test(f[14])) names.add(f.slice(14).join(' ').replace(/\\/g, '/').toLowerCase());
  }
  return [...names];
}

/** The options of an LDCad meta line: "[gender=M] [pos=0 0 0]" -> { gender: 'M', pos: '0 0 0' }. */
function options(text) {
  const out = {};
  for (const m of text.matchAll(/\[(\w+)=([^\]]*)\]/g)) out[m[1].toLowerCase()] = m[2].trim();
  return out;
}

const numbers = (text, count, fallback) => {
  const n = String(text ?? '').trim().split(/\s+/).map(Number);
  return n.length === count && n.every(Number.isFinite) ? n : fallback;
};

/** A `0 !LDCAD SNAP_CYL` line as connectors, in the coordinates of the file it is in. */
export function snapCylinder(text) {
  const o = options(text);
  const secs = String(o.secs ?? '').trim().split(/\s+/);
  let total = 0;
  let axle = false;
  for (let i = 0; i + 2 < secs.length; i += 3) {
    if (/^A/i.test(secs[i])) axle = true;
    total += Math.abs(Number(secs[i + 2])) || 0;
  }
  const [px, py, pz] = numbers(o.pos, 3, [0, 0, 0]);
  const ori = numbers(o.ori, 9, IDENTITY);
  const axis = unit(apply(ori, Y));
  const centred = /^(true|1)$/i.test(o.center ?? '');
  const studs = Math.max(1, Math.round(total / SEGMENT));
  const mid = add(v(px, py, pz), centred ? v(0, 0, 0) : scale(axis, total / 2));
  return along(axle ? 'axle' : 'round', /^F/i.test(o.gender ?? 'M') ? 'F' : 'M', studs, axis, mid);
}

const HOLES = new Set(['connhole.dat', 'beamhole.dat']);
// the axle hole primitives that are the hole's surface (#160): one LDU long along their Y axis, scaled
const AXLE_HOLES = new Set(['axlehole.dat', 'axlehol4.dat', 'axlehol5.dat', 'axlehol6.dat', 'axlehol7.dat', 'axl2hole.dat', 'axl3hole.dat', 'axl4hole.dat']);
// wheel holding pins (#160): from the base (origin) to the tip at -12 LDU along their Y axis (wpin5a: -8)
const WHEEL_PINS = new Map([['wpin.dat', 12], ['wpin2.dat', 12], ['wpin2a.dat', 12], ['wpin3.dat', 12], ['wpin4.dat', 12], ['wpin5a.dat', 8]]);
const WHEEL_HUBS = new Set(['wpinhole.dat', 'wpinhol2.dat']); // notched hubs, -1 to 0 along their Y axis

/**
 * The connectors in a part's LDraw text, with its sub-parts from `files` (lower-case name with "/" ->
 * text). Returns [] when the file has no connection data.
 */
export function connectorsFromLdraw(text, files = new Map()) {
  const found = [];
  const ends = [];
  const figure = { hips: [], knobs: [], tubes: [] }; // Minifig primitives (#162)
  const axleEnds = []; // the end faces of male axles (#168)
  const teeth = []; // gear teeth (#168)
  function walk(source, matrix, offset, depth) {
    for (const raw of String(source ?? '').split(/\r\n|\r|\n/)) {
      const line = raw.trim();
      const snap = /^0\s+!LDCAD\s+SNAP_CYL\b(.*)$/i.exec(line);
      if (snap) {
        for (const c of snapCylinder(snap[1])) found.push({ ...c, at: add(apply(matrix, c.at), offset), axis: unit(apply(matrix, c.axis)) });
        continue;
      }
      const f = line.split(/\s+/);
      if (f[0] !== '1' || f.length < 15) continue;
      const n = f.slice(2, 14).map(Number);
      if (n.some((x) => !Number.isFinite(x))) continue;
      const name = f.slice(14).join(' ').replace(/\\/g, '/').toLowerCase();
      const at = add(apply(matrix, v(n[0], n[1], n[2])), offset);
      const m = multiply(matrix, n.slice(3));
      const column = apply(m, Y);
      const axis = unit(column);
      if (HOLES.has(name)) found.push({ kind: 'round', gender: 'F', at, axis });
      else if (AXLE_HOLES.has(name)) {
        const long = length(column);
        if (long < 2) continue; // a ring, not a hole
        found.push(...along('axle', 'F', Math.max(1, Math.round(long / SEGMENT)), axis, add(at, scale(column, 0.5))));
      } else if (WHEEL_PINS.has(name)) {
        found.push({ kind: 'wheel', gender: 'M', at: sub(at, scale(column, WHEEL_PINS.get(name) / 2)), axis, toward: scale(axis, -1) });
      } else if (WHEEL_HUBS.has(name)) found.push({ kind: 'wheel', gender: 'F', at: sub(at, scale(column, 0.5)), axis });
      else if (name === 'peghole.dat') ends.push({ at, axis });
      else if (name === 'hipstud.dat') figure.hips.push(at);
      else if (name === 'knob1.dat') figure.knobs.push(at);
      else if (/^stud4[a-z\d]*\.dat$/.test(name)) figure.tubes.push({ at, axis });
      // male Technic pins and axles (#168, ADR 0006 addendum): a pin primitive is 20 LDU of pin from its
      // collar along its -Y; `axleend20.dat` 20 LDU of axle the same way; the end faces of an axle
      // (`axleend.dat`, `axleend2.dat`) point into the axle: two facing each other bound it
      else if (PIN_PRIMITIVE.test(name)) found.push({ kind: 'round', gender: 'M', at: sub(at, scale(axis, SEGMENT / 2)), axis });
      else if (name === 'axleend20.dat') found.push({ kind: 'axle', gender: 'M', at: sub(at, scale(axis, SEGMENT / 2)), axis });
      else if (name === 'axleend.dat' || name === 'axleend2.dat') axleEnds.push({ at, axis });
      else if (TOOTH.test(name)) teeth.push({ at, count: Number(TOOTH.exec(name)[1]) });
      else if (name === 'joint8ball.dat') found.push(ballJoint('M', at)); // a ball joint (#169)
      else if (/^joint8socket\d*\.dat$/.test(name)) found.push(ballJoint('F', at));
      else if (clipOf(name)) {
        const clip = clipOf(name); // a clip holding a bar (#167)
        found.push({ kind: 'clip', gender: 'F', at: add(at, apply(m, clip.at)), axis: unit(apply(m, clip.axis)) });
      } else if (clickHinge(name)) {
        const joint = clickJoint(clickHinge(name), at, axis); // a click hinge standing up (#165)
        if (joint) found.push(joint);
      }
      else if (files.has(name) && depth < 8) walk(files.get(name), m, at, depth + 1);
    }
  }
  walk(text, IDENTITY, v(0, 0, 0), 0);
  found.push(...figureFromPrimitives(figure));
  // an axle between two end faces that face each other on one line
  axleEnds.forEach((a, i) => {
    for (const b of axleEnds.slice(i + 1)) {
      const d = sub(b.at, a.at);
      const long = length(d);
      if (long < SEGMENT / 2 || length(cross(d, a.axis)) > EPS * long || dot(a.axis, d) <= 0 || dot(b.axis, d) >= 0) continue;
      found.push(...along('axle', 'M', Math.max(1, Math.round(long / SEGMENT)), unit(d), scale(add(a.at, b.at), 0.5)));
    }
  });
  const gear = gearOf(teeth);
  if (gear) found.push(gear);
  // two ends of a peg hole on one line, at most a stud apart, are one hole between them
  const used = new Set();
  ends.forEach((a, i) => {
    if (used.has(i)) return;
    const j = ends.findIndex((b, k) => k > i && !used.has(k) && parallel(a.axis, b.axis) && length(sub(b.at, a.at)) <= SEGMENT + EPS
      && length(cross(sub(b.at, a.at), a.axis)) < EPS);
    if (j >= 0) used.add(j);
    found.push({ kind: 'round', gender: 'F', at: j >= 0 ? scale(add(a.at, ends[j].at), 0.5) : a.at, axis: a.axis });
  });
  // one connector per place: the four teeth of an axle hole are drawn with one primitive each
  const seen = new Set();
  return found.map((c) => ({ ...c, at: tidy(c.at), axis: tidy(c.axis), ...(c.toward ? { toward: tidy(c.toward) } : {}) }))
    .filter((c) => {
      const key = `${c.kind} ${c.gender} ${c.at.x} ${c.at.y} ${c.at.z}`;
      return !seen.has(key) && seen.add(key);
    });
}

const PIN_PRIMITIVE = /^(connect\d*|confric\d*)\.dat$/;
const TOOTH = /^tooth?(\d+)\.dat$/;

/**
 * A gear from its teeth (#168: `toothN.dat`, one primitive per tooth of a gear with N teeth): { kind:
 * 'gear', gender: 'N', at, axis, teeth } with the middle of the teeth and the axis they turn about; null
 * without teeth. Gears do not hold each other; meshes() finds the ones that mesh.
 */
export function gearOf(teeth) {
  if (teeth.length < 3) return null;
  const at = scale(teeth.reduce((s, t) => add(s, t.at), v(0, 0, 0)), 1 / teeth.length);
  let axis = null;
  for (let i = 1; i < teeth.length && !axis; i += 1) {
    const n = cross(sub(teeth[0].at, at), sub(teeth[i].at, at));
    if (length(n) > EPS) axis = unit(n);
  }
  return axis && { kind: 'gear', gender: 'N', at: tidy(at), axis: tidy(axis), teeth: teeth[0].count };
}

/** A gear's pitch radius in LDU: two Technic gears mesh when their axles are (teeth1 + teeth2) / 32 studs apart. */
export const pitchRadius = (teeth) => (teeth * SEGMENT) / 16;

/**
 * The gears that mesh (#168): [{ a, b }] for two gears (from [{ id, connectors }] in model coordinates)
 * with parallel axes in one plane whose middles are their two pitch radii apart (within 1.5 LDU).
 */
export function meshes(placed) {
  const gears = placed.flatMap(({ id, connectors }) => connectors.filter((c) => c.kind === 'gear').map((c) => ({ id, c })));
  const out = [];
  gears.forEach(({ id, c }, i) => {
    for (const { id: other, c: d } of gears.slice(i + 1)) {
      if (other === id || !parallel(c.axis, d.axis)) continue;
      const between = sub(d.at, c.at);
      if (Math.abs(dot(between, unit(c.axis))) > 1) continue;
      if (Math.abs(length(between) - pitchRadius(c.teeth) - pitchRadius(d.teeth)) > 1.5) continue;
      out.push(id < other ? { a: id, b: other } : { a: other, b: id });
    }
  });
  return out;
}

/**
 * The connectors of a part: from its LDraw data, else from the tables, else none; and its door hinges,
 * tyre and train wheel seats, and its Minifig joints (the table and the parts it is made of first, else
 * the Minifig primitives in its file), with a clip at each upright hand grip for a plain bar (#220).
 */
export function connectorsOf(part, text, files) {
  const name = String(part).toLowerCase();
  const own = connectorsFromLdraw(text, files);
  const plain = own.filter((c) => c.kind !== 'fig');
  const figure = figureConnectors(name, text);
  const joints = figure.length ? figure : own.filter((c) => c.kind === 'fig');
  return [
    ...(plain.length ? plain : (CURATED[name] ?? RIM_HUBS[name] ?? [])), ...(PIVOTS[name] ?? []), ...(WHEELS[name] ?? []), ...(HINGES[name] ?? []), ...(BARS[name] ?? []),
    ...joints, ...handClips(joints), // a hand's grip holds a plain bar too (#220)
  ];
}

/** True when a part has Minifig joints (#162): its origin is a joint, so its box is measured exactly. */
export const isFigure = (list) => list.some((c) => c.kind === 'fig');

/** True when the axes are parallel (either way). */
export function parallel(a, b) {
  return length(cross(unit(a), unit(b))) < EPS;
}

const JOINTS = new Set(['hinge', 'swivel']);
/** True for a hinge or turntable connector (#165): its part turns or bends about it in steps. */
export const isJoint = (c) => JOINTS.has(c?.kind);

/** True when a male and a female connector fit each other. */
export function fits(a, b) {
  if (a.gender === b.gender || a.gender === 'N' || b.gender === 'N') return false;
  if (a.kind === 'fig' || b.kind === 'fig') return a.kind === b.kind && slotFits(a.slot, b.slot);
  if (a.kind === 'pivot' || b.kind === 'pivot') return a.kind === b.kind && a.family === b.family;
  const [m, f] = a.gender === 'M' ? [a, b] : [b, a];
  if (m.kind === 'bar' || f.kind === 'clip' || m.kind === 'clip' || f.kind === 'bar') return m.kind === 'bar' && f.kind === 'clip'; // bars.js places them (#167)
  if (JOINTS.has(m.kind) || JOINTS.has(f.kind)) return m.kind === f.kind && m.family === f.family; // hinges and turntables (#165)
  if (m.kind === 'tyre' || f.kind === 'tyre') return m.kind === f.kind && tyreFits(f.rim, m.tyre);
  if (m.kind === 'train' || f.kind === 'train') return m.kind === f.kind;
  // a wheel pin goes into a wheel hub or a Technic pin hole; a Technic pin into a wheel hub (#160)
  if (f.kind === 'wheel') return m.kind === 'wheel' || m.kind === 'round';
  if (m.kind === 'wheel') return f.kind === 'round';
  if (f.kind === 'round') return m.kind === 'round' || m.kind === 'axle';
  return m.kind === 'axle' && f.kind === 'axle';
}

/** A connector of a part tilted (#164), turned by quarter turns (and `swing` degrees) about Y and moved to `position`. */
export function placeConnector(c, rotation, position = v(0, 0, 0), swing = 0, tilt = 0, bend = 0, bendAxis = 'x') {
  const m = rotationMatrix(rotation, swing, tilt, bend, bendAxis);
  const out = { ...c, at: tidy(add(apply(m, c.at), position)), axis: tidy(apply(m, c.axis)) };
  for (const key of ['toward', 'open']) if (c[key]) out[key] = tidy(apply(m, c[key]));
  return out;
}

/** The connectors of a placed part ({ position, rotation, swing, tilt }) in model coordinates. */
export const placedConnectors = (list, p) => list.map((c) => placeConnector(c, p.rotation, p.position, p.swing ?? 0, p.tilt ?? 0, p.bend ?? 0, p.bendAxis ?? 'x'));

export const OPENING_COST = 0.05; // per LDU from the hinge: of the two sides of an opening, the nearer hinge wins

/**
 * How far a ray passes from a frame's hinge side `t` (#153), or through its opening (#214): a frame side
 * with a `width` takes a pointer anywhere between its hinge line and the other side, `toward` it, at a
 * small cost per LDU away from the hinge, so a tap in the middle of a doorway hangs the door in the frame
 * (on the side nearer to the finger) instead of finding the floor behind it.
 */
export function openingDistance(ray, t) {
  let best = segmentDistance(ray, t.at, t.axis, t.span ?? 0);
  if (!t.width || !t.toward) return best;
  for (let i = 1; i <= 4; i += 1) {
    const d = (t.width * i) / 5;
    best = Math.min(best, segmentDistance(ray, add(t.at, scale(unit(t.toward), d)), t.axis, t.span ?? 0) + d * OPENING_COST);
  }
  return best;
}

/** The distance from a ray to the line through `at` along `axis`, `span` each way (a door's hinge). */
export function segmentDistance(ray, at, axis, span) {
  const n = 16;
  let best = Infinity;
  for (let i = -n; i <= n; i += 1) best = Math.min(best, rayDistance(ray, add(at, scale(unit(axis), (span * i) / n))));
  return best;
}

/** The distance from a point to a ray { origin, dir }. */
export function rayDistance(ray, point) {
  const dir = unit(ray.dir);
  const d = sub(point, ray.origin);
  const t = Math.max(0, dot(d, dir));
  return length(sub(d, scale(dir, t)));
}

export const RADIUS = 16;
/** How near the pointer must come to a frame's hinge line: two studs, so a tap on the frame finds it. */
export const PIVOT_RADIUS = 40;
export const SWINGS = 3; // closed, 45 and 90 degrees open

/**
 * Where a door goes into a frame: the door's pivot `c` on the frame's pivot `t`, `turn` quarter turns
 * when closed, then `step` eighths (0 to 2) open towards the frame's open side. { position, rotation,
 * swing } or null when the door does not face into the frame at that turn.
 */
export function pivotPlacement(c, t, turn, step = 0) {
  const closed = placeConnector(c, turn);
  if (!parallel(closed.axis, t.axis) || dot(closed.toward, t.toward) < 1 - EPS) return null;
  let degrees = normalizeRotation(turn) * 90;
  if (step && c.swings && t.open) {
    const sign = dot(placeConnector(c, turn, v(0, 0, 0), 45).toward, t.open) > 0 ? 1 : -1;
    degrees += sign * 45 * Math.min(step, SWINGS - 1);
  }
  const { rotation, swing } = turnOf(degrees);
  const placed = placeConnector(c, rotation, v(0, 0, 0), swing);
  return { position: tidy(sub(t.at, placed.at)), rotation, swing };
}

/**
 * The next swing of a door that is in a frame (closed, 45, 90 degrees open, closed again): the door's
 * { position, rotation, swing } and the frame's id, or null when the placed part `p` (with its
 * connectors `own`) hangs in none of the `targets` ([{ id, connectors }] in model coordinates).
 */
export function nextSwing({ own, p, targets }) {
  for (const c of own.filter((o) => o.kind === 'pivot' && o.swings)) {
    const now = placeConnector(c, p.rotation, p.position, p.swing ?? 0);
    for (const { id, connectors } of targets) {
      for (const t of connectors) {
        if (!fits(c, t) || length(sub(now.at, t.at)) > 1) continue;
        for (let k = 0; k < 4; k += 1) {
          if (!pivotPlacement(c, t, k)) continue;
          const diff = ((normalizeRotation(p.rotation) * 90 + (p.swing ?? 0) - k * 90) % 360 + 540) % 360 - 180;
          const step = Math.round(Math.abs(diff) / 45);
          return { ...pivotPlacement(c, t, k, (step + 1) % SWINGS), target: id, step: (step + 1) % SWINGS };
        }
      }
    }
  }
  return null;
}

/**
 * Where a part with the connectors `own` goes to connect to a connector near the pointer's ray:
 * { position, rotation, target, connector } or null. `targets` are [{ id, connectors }] of nearby
 * parts in model coordinates. The turn `rotation` is kept when it fits, else the next one that does;
 * of the two ends of a pin, the one that leaves the rest of the part towards the viewer is used.
 * A door goes into a frame near the pointer facing into it, `step` eighths open (#153); then the
 * result also has `swing` (0 or 45 degrees on top of the turn).
 */
export function connectionPlacement({ own, rotation = 0, step = 0, angle = 0, targets, ray, radius = RADIUS }) {
  let best = null;
  for (const { id, connectors } of targets) {
    for (const t of connectors) {
      if (t.kind === 'bar' || t.kind === 'clip') continue; // anywhere along a bar: bars.js (#167)
      const door = t.kind === 'pivot';
      const distance = door ? openingDistance(ray, t) : rayDistance(ray, t.at);
      const reach = door ? PIVOT_RADIUS : t.kind === 'fig' ? FIG_RADIUS : 0;
      if (distance > Math.max(radius, reach)) continue;
      for (let k = 0; k < 4; k += 1) {
        const turn = normalizeRotation(rotation + k);
        for (const c of own) {
          if (!fits(c, t)) continue;
          if (door) {
            const hung = pivotPlacement(c, t, turn, step);
            const score = [distance, 0, 0];
            if (hung && (!best || less(score, best.score))) best = { ...hung, target: id, connector: t, score };
            continue;
          }
          if (isJoint(t)) {
            // a hinge or a turntable (#165): turned `angle` degrees about the joint
            const joined = jointPlacement(c, t, turn, angle);
            const score = [distance, k, 0];
            if (joined && (!best || less(score, best.score))) best = { ...joined, target: id, connector: t, score };
            continue;
          }
          const placed = placeConnector(c, turn);
          if (t.kind === 'fig') {
            // a figure part faces the way the figure faces; a shortcut's hand may be tilted (#162)
            if (dot(placed.toward, t.toward) < 0.5) continue;
          } else {
            if (!parallel(placed.axis, t.axis)) continue;
            if (placed.toward && t.toward && dot(placed.toward, t.toward) < 1 - EPS) continue; // a tyre faces like its rim
          }
          const position = tidy(sub(t.at, placed.at));
          const score = [distance, k, length(sub(position, ray.origin))];
          if (!best || less(score, best.score)) best = { position, rotation: turn, target: id, connector: t, score };
        }
      }
    }
  }
  if (!best) return null;
  const { score, ...result } = best; // eslint-disable-line no-unused-vars
  return result;
}

/**
 * Where a part goes on a hinge or turntable joint (#165): its connector `c` on the other part's `t`,
 * `turn` quarter turns, then `angle` degrees about the joint (a swivel turns about the vertical axis, a
 * hinge bends about its own axis): { position, rotation, swing, bend?, bendAxis? }, or null when the
 * axes do not line up or the parts would not face each other.
 */
export function jointPlacement(c, t, turn, angle = 0) {
  const flat = placeConnector(c, turn);
  if (!parallel(flat.axis, t.axis)) return null;
  if (c.opposite && flat.toward && t.toward && dot(flat.toward, t.toward) > -1 + EPS) return null;
  if (c.kind === 'swivel') {
    const { rotation, swing } = turnOf(normalizeRotation(turn) * 90 + angle);
    const placed = placeConnector(c, rotation, v(0, 0, 0), swing);
    return { position: tidy(sub(t.at, placed.at)), rotation, swing };
  }
  const bendAxis = Math.abs(c.axis.z) > 0.5 ? 'z' : 'x';
  const placed = placeConnector(c, turn, v(0, 0, 0), 0, 0, angle, bendAxis);
  return { position: tidy(sub(t.at, placed.at)), rotation: normalizeRotation(turn), swing: 0, ...(angle ? { bend: angle, ...(bendAxis === 'z' ? { bendAxis } : {}) } : {}) };
}

/**
 * The next step of a part `p` (with its connectors `own`) on a hinge or turntable joint (#165): its
 * { position, rotation, swing, bend, bendAxis, angle } and the other part's id, or null when it sits on
 * none of the `targets` ([{ id, connectors }] in model coordinates).
 */
export function nextJointStep({ own, p, targets }) {
  for (const c of own.filter(isJoint)) {
    const now = placeConnector(c, p.rotation, p.position, p.swing ?? 0, p.tilt ?? 0, p.bend ?? 0, p.bendAxis ?? 'x');
    for (const { id, connectors } of targets) {
      for (const t of connectors) {
        if (!fits(c, t) || length(sub(now.at, t.at)) > 1) continue;
        const step = c.step ?? t.step ?? 15;
        if (c.kind === 'swivel') {
          const degrees = nextAngle('swivel', normalizeRotation(p.rotation) * 90 + (p.swing ?? 0), step);
          const { rotation, swing } = turnOf(degrees);
          const placed = placeConnector(c, rotation, v(0, 0, 0), swing, p.tilt ?? 0, p.bend ?? 0, p.bendAxis ?? 'x');
          return { position: tidy(sub(t.at, placed.at)), rotation, swing, bend: p.bend ?? 0, bendAxis: p.bendAxis ?? 'x', angle: degrees, target: id };
        }
        const bendAxis = Math.abs(c.axis.z) > 0.5 ? 'z' : 'x';
        const bend = nextAngle('hinge', p.bend ?? 0, step);
        const placed = placeConnector(c, p.rotation, v(0, 0, 0), p.swing ?? 0, p.tilt ?? 0, bend, bendAxis);
        return { position: tidy(sub(t.at, placed.at)), rotation: p.rotation, swing: p.swing ?? 0, bend, bendAxis, angle: bend, target: id };
      }
    }
  }
  return null;
}

function less(a, b) {
  for (let i = 0; i < a.length; i += 1) {
    if (Math.abs(a[i] - b[i]) > EPS) return a[i] < b[i];
  }
  return false;
}

// ---- wheels (#160) ----
// Rims, tyres and train wheels are drawn about their own Z axis through the origin; wheel holder pins
// run along X. The numbers were read from the parts' files in the LDraw parts library (CC BY 2.0 and
// CC BY 4.0, library.ldraw.org) and are listed in docs/SOURCES.md:
// - hubs of rims whose files have no hub primitive: the middle of the hub on the Z axis, from the
//   rim's own box (4624, 34337, 42610, 50944, 55981, 93593-93595, 30838, 11208 are symmetric: z = 0;
//   30027a and 6014a are drawn like 30027b and 6014b, whose `wpinhol2.dat` hubs run z 2..10 and
//   0.5..8; 2695's hub is the middle of its back, z = -8);
// - tyres: inner radius about Z (the smallest distance of the tyre's points from the axis), rims: the
//   outer radius (the largest), both read from the files; a tyre goes on a rim listed for it whose
//   outer radius is 0 to 3 LDU more than the tyre's inner one (the tyre grips the rim);
// - train wheels: 57878 and 38340 sit on the bogies 2878 and 38339 at x = -50 and 50, y = 34 (the
//   files 2878c02, 57877c01 and 38339c02 put them there), facing outwards.
const hub = (z = 0) => ({ kind: 'wheel', gender: 'F', at: v(0, 0, z), axis: Z });

/** Hubs of common rims whose files have no hub primitive (used like CURATED). */
export const RIM_HUBS = Object.freeze({
  '4624.dat': [hub()], '34337.dat': [hub()], '42610.dat': [hub()], '50944.dat': [hub()], '55981.dat': [hub()],
  '93593.dat': [hub()], '93594.dat': [hub()], '93595.dat': [hub()], '30838.dat': [hub()], '11208.dat': [hub()],
  '30027a.dat': [hub(6)], '6014a.dat': [hub(4.25)], '2695.dat': [hub(-8)],
});

/** Outer radius of rims, in LDU about their Z axis. */
export const RIM_RADIUS = Object.freeze({
  '4624.dat': 10, '34337.dat': 10, '30027a.dat': 10, '30027b.dat': 10, '30027c.dat': 10, '30027d.dat': 10, '74967.dat': 10,
  '6014a.dat': 13, '6014b.dat': 13, '93593.dat': 14, '93594.dat': 14, '93595.dat': 14, '50944.dat': 14, '30838.dat': 14,
});
/** Tyres: inner radius in LDU and the rims they go on (the kids' pairs first). */
export const TYRES = Object.freeze({
  '3641.dat': { inner: 8, rims: ['4624.dat', '34337.dat'] },
  '87414.dat': { inner: 8.7, rims: ['4624.dat', '34337.dat'] },
  '51011.dat': { inner: 10, rims: ['4624.dat', '34337.dat'] },
  '30028b.dat': { inner: 8, rims: ['30027a.dat', '30027b.dat', '30027c.dat', '30027d.dat', '74967.dat'] },
  '6015.dat': { inner: 12, rims: ['6014a.dat', '6014b.dat'] },
  '87697.dat': { inner: 12, rims: ['6014a.dat', '6014b.dat'] },
  '50951.dat': { inner: 12, rims: ['93593.dat', '93594.dat', '93595.dat', '50944.dat', '30838.dat'] },
});

/** True when the tyre's inner radius fits the rim's outer one: the rim is 0 to 3 LDU bigger. */
export const radiusFits = (rimOuter, tyreInner) => rimOuter - tyreInner >= -EPS && rimOuter - tyreInner <= 3 + EPS;

/** True when a tyre goes on a rim: a listed pair whose radii fit. */
export function tyreFits(rim, tyre) {
  const t = TYRES[tyre];
  return !!t && t.rims.includes(rim) && radiusFits(RIM_RADIUS[rim] ?? 0, t.inner);
}

const seat = (rim) => ({ kind: 'tyre', gender: 'F', at: v(0, 0, 0), axis: Z, toward: Z, rim });
const TRAIN_WHEEL = [{ kind: 'train', gender: 'M', at: v(0, 0, 0), axis: Z, toward: Z }];
const BOGIE = [
  { kind: 'train', gender: 'F', at: v(-50, 34, 0), axis: X, toward: X },
  { kind: 'train', gender: 'F', at: v(50, 34, 0), axis: X, toward: v(-1, 0, 0) },
];

/** Seats for tyres on rims and for train wheels on bogies; added to a part's other connectors. */
export const WHEELS = Object.freeze({
  ...Object.fromEntries(Object.keys(RIM_RADIUS).map((rim) => [rim, [seat(rim)]])),
  ...Object.fromEntries(Object.keys(TYRES).map((tyre) => [tyre, [{ kind: 'tyre', gender: 'M', at: v(0, 0, 0), axis: Z, toward: Z, tyre }]])),
  '57878.dat': TRAIN_WHEEL,
  '38340.dat': TRAIN_WHEEL,
  '2878.dat': BOGIE,
  '38339.dat': BOGIE,
});

/**
 * The connections that hold placed parts together (#160): [{ a, b }] for every two parts (given as
 * [{ id, connectors }] in model coordinates) with a male and a female connector that fit on the same
 * place with their axes in line. The stability check counts them like studs.
 */
export function jointsOf(placed) {
  const key = (x, y, z) => `${x} ${y} ${z}`;
  const females = new Map();
  for (const { id, connectors } of placed) {
    for (const c of connectors) {
      if (c.gender !== 'F') continue;
      const k = key(Math.round(c.at.x), Math.round(c.at.y), Math.round(c.at.z));
      if (!females.has(k)) females.set(k, []);
      females.get(k).push({ id, c });
    }
  }
  // the places a male connector may meet a female one less than 1 LDU away: both roundings of each axis
  const near = (p) => {
    const [xs, ys, zs] = [p.x, p.y, p.z].map((n) => [...new Set([Math.floor(n), Math.ceil(n)])]);
    return xs.flatMap((x) => ys.flatMap((y) => zs.map((z) => key(x, y, z))));
  };
  const joints = new Map();
  for (const { id, connectors } of placed) {
    for (const m of connectors) {
      if (m.gender !== 'M') continue;
      for (const { id: other, c } of near(m.at).flatMap((k) => females.get(k) ?? [])) {
        if (other === id || !fits(m, c) || length(sub(m.at, c.at)) > 1) continue;
        if (m.kind !== 'fig' && !parallel(m.axis, c.axis)) continue;
        const [a, b] = id < other ? [id, other] : [other, id];
        joints.set(`${a} ${b}`, { a, b });
      }
    }
  }
  return [...joints.values()];
}
