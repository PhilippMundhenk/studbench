// Stud snapping and collisions for bricks and plates, in LDraw units and axes (-Y up). Pure.
// A part's size: { w, d, h } = studs along X, studs along Z, body height in LDU (24 brick, 8 plate).
// Studs sit on a 20 LDU grid; the baseplate's studs are at odd multiples of 10, so a part with an
// odd number of studs along an axis has its centre on a stud, an even one between two studs.
import { BASEPLATE_STUDS, STUD } from './coords.js';
import { t } from './i18n.js';
import { normalizeRotation, rotationMatrix } from './model.js';

const EPSILON = 0.5;
// the model's baseplate (#96): parts must stay on it; without one they may stand anywhere on the ground
// within GROUND studs of the centre
export const GROUND = 160;
let plate = { width: BASEPLATE_STUDS, depth: BASEPLATE_STUDS, none: false };
/** Sets the baseplate the rules check against: { width, depth, none }. */
export function setPlate(next) {
  plate = { width: next.width, depth: next.depth, none: !!next.none };
}
export const currentPlate = () => ({ ...plate });

/**
 * A part's size from its bounding box in LDraw coordinates (studs on top are above y = 0). With
 * `exact` (parts that hang on a hinge, #153: a door's origin is its hinge, not its middle) also its
 * exact box around the origin: the middle { ox, oz } and the half sizes { hx, hz } in LDU, and `top`
 * when the part reaches higher than its studs (a garage door hangs from its pins).
 */
export function sizeFromBox(box, { exact = false } = {}) {
  const size = {
    w: Math.max(1, Math.round((box.max.x - box.min.x) / STUD)),
    d: Math.max(1, Math.round((box.max.z - box.min.z) / STUD)),
    h: Math.max(1, Math.round(box.max.y)),
  };
  if (!exact) return size;
  const r = (n) => Math.round(n * 2) / 2 + 0;
  return {
    ...size,
    ox: r((box.min.x + box.max.x) / 2), oz: r((box.min.z + box.max.z) / 2),
    hx: r((box.max.x - box.min.x) / 2), hz: r((box.max.z - box.min.z) / 2),
    ...(box.min.y < -STUD / 5 ? { top: r(box.min.y) } : {}),
  };
}

/**
 * The size of a part tilted on its side or upside down (#164), as an exact box in the tilted part's
 * frame (before its turn about Y): its footprint, height below the origin, `top` above it and the
 * middle and half sizes; the size itself when upright. A tilted part has no studs on top.
 */
export function orientedSize(size, tilt = 0, bend = 0, bendAxis = 'x') {
  if ((!tilt && !bend) || !size) return size;
  const [cx, cz] = [size.ox ?? 0, size.oz ?? 0];
  const [hw, hd] = [size.hx ?? (size.w * STUD) / 2, size.hz ?? (size.d * STUD) / 2];
  const m = rotationMatrix(0, 0, tilt, bend, bendAxis); // a hinge part bent (#165) too
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const x of [cx - hw, cx + hw]) for (const y of [size.top ?? 0, size.h]) for (const z of [cz - hd, cz + hd]) {
    const p = [m[0] * x + m[1] * y + m[2] * z, m[3] * x + m[4] * y + m[5] * z, m[6] * x + m[7] * y + m[8] * z];
    for (let i = 0; i < 3; i += 1) { lo[i] = Math.min(lo[i], p[i]); hi[i] = Math.max(hi[i], p[i]); }
  }
  const r = (n) => Math.round(n * 2) / 2 + 0;
  return {
    w: Math.max(1, Math.round((hi[0] - lo[0]) / STUD)), d: Math.max(1, Math.round((hi[2] - lo[2]) / STUD)), h: r(hi[1]),
    ox: r((lo[0] + hi[0]) / 2), oz: r((lo[2] + hi[2]) / 2), hx: r((hi[0] - lo[0]) / 2), hz: r((hi[2] - lo[2]) / 2),
    top: r(lo[1]), studs: [],
  };
}

/** The footprint in studs after a number of quarter turns. */
export function footprint(size, rotation) {
  return normalizeRotation(rotation) % 2 ? { w: size.d, d: size.w } : { w: size.w, d: size.d };
}

const grid = (n) => Array.from({ length: n }, (_, i) => (i - (n - 1) / 2) * STUD + 0);
const thousandths = (n) => Math.round(n * 1000) / 1000 + 0;

/**
 * Where a part's stud holes are across and along (#211), in its own frame turned by `rotation`:
 * { x: [...], z: [...] } in LDU from its origin. They are the columns of its own studs when it has two
 * or more along that axis (a wheel holder's pins make its box a stud wider than its 2 × 2 studs, so the
 * box alone would put it half a stud off where it was tapped), else the box's grid (also a jumper,
 * whose one stud sits between its two holes).
 */
export function holeColumns(size, rotation) {
  const f = footprint(size, rotation);
  const out = { x: grid(f.w), z: grid(f.d) };
  if (!Array.isArray(size.studs) || size.studs.length < 2) return out;
  const m = rotationMatrix(rotation);
  const along = (fn) => [...new Set(size.studs.map(fn).map(thousandths))].sort((a, b) => a - b);
  const xs = along((s) => m[0] * s.x + m[2] * s.z);
  const zs = along((s) => m[6] * s.x + m[8] * s.z);
  if (xs.length > 1) out.x = xs;
  if (zs.length > 1) out.z = zs;
  return out;
}

/** The place nearest to `value` for a part whose hole is `hole` LDU from its origin: that hole on a stud. */
const onGrid = (value, hole) => Math.round((value + hole - STUD / 2) / STUD) * STUD - hole + STUD / 2 + 0; // + 0 turns -0 into 0

/**
 * The nearest grid position for the centre of a footprint: its holes on the studs, the part centred
 * under the point as near as the studs allow (#211).
 */
export function snapCentre(x, z, size, rotation) {
  const c = holeColumns(size, rotation);
  return { x: onGrid(x, c.x[0]), z: onGrid(z, c.z[0]) };
}

/**
 * The box a part fills: { min, max } in LDraw coordinates (body only, without studs). A part with an
 * exact box (size.ox, hx, ...) or a swing of 45 degrees (#153) gets the box around its turned body.
 */
export function partBox(size, position, rotation, swing = 0) {
  if (swing || size.hx !== undefined) {
    const m = rotationMatrix(rotation, swing);
    const [hw, hd] = [size.hx ?? (size.w * STUD) / 2, size.hz ?? (size.d * STUD) / 2];
    const [cx, cz] = [size.ox ?? 0, size.oz ?? 0];
    const xs = [];
    const zs = [];
    for (const [x, z] of [[cx - hw, cz - hd], [cx + hw, cz - hd], [cx - hw, cz + hd], [cx + hw, cz + hd]]) {
      xs.push(position.x + m[0] * x + m[2] * z);
      zs.push(position.z + m[6] * x + m[8] * z);
    }
    const r = (n) => Math.round(n * 1000) / 1000 + 0;
    return {
      min: { x: r(Math.min(...xs)), y: position.y + (size.top ?? 0), z: r(Math.min(...zs)) },
      max: { x: r(Math.max(...xs)), y: position.y + size.h, z: r(Math.max(...zs)) },
    };
  }
  const f = footprint(size, rotation);
  return {
    min: { x: position.x - (f.w * STUD) / 2, y: position.y, z: position.z - (f.d * STUD) / 2 },
    max: { x: position.x + (f.w * STUD) / 2, y: position.y + size.h, z: position.z + (f.d * STUD) / 2 },
  };
}

/**
 * The studs on a placed part's top in model coordinates ({ x, z }), from its size's `studs` (the studs
 * read from its file, #161); undefined when they are not known (the box rule applies).
 */
export function placedStuds(size, p) {
  if (!Array.isArray(size?.studs)) return undefined;
  const m = rotationMatrix(p.rotation ?? 0, p.swing ?? 0);
  const r = (n) => Math.round(n * 1000) / 1000 + 0;
  return size.studs.map((s) => ({ x: r(p.position.x + m[0] * s.x + m[2] * s.z), z: r(p.position.z + m[6] * s.x + m[8] * s.z) }));
}

/**
 * The centre for a footprint whose underside takes one of `studs` (#161): of the places where one of its
 * stud holes is on one of the studs, the nearest to (x, z). A jumper's stud is half a stud off the grid,
 * so a part on it is too.
 */
export function studCentre(x, z, size, rotation, studs) {
  const holes = holeColumns(size, rotation);
  let best = null;
  for (const s of studs) {
    for (const hx of holes.x) {
      for (const hz of holes.z) {
        const c = { x: thousandths(s.x - hx), z: thousandths(s.z - hz) };
        const d = Math.hypot(c.x - x, c.z - z);
        if (!best || d < best.d - 1e-6) best = { ...c, d };
      }
    }
  }
  return { x: best.x, z: best.z };
}

/** True when two boxes share volume (touching faces do not count). */
export function overlaps(a, b) {
  return ['x', 'y', 'z'].every((axis) => a.min[axis] < b.max[axis] - EPSILON && b.min[axis] < a.max[axis] - EPSILON);
}

/**
 * A point on the ground brought onto the baseplate (#151): { x, z, off }, `off` when it was outside
 * the plate (or, without one, outside the ground), so a finger beyond the plate's edge shows the part
 * at the nearest edge in red and never places it far away.
 */
export function ontoPlate(x, z) {
  const hx = ((plate.none ? GROUND : plate.width) * STUD) / 2;
  const hz = ((plate.none ? GROUND : plate.depth) * STUD) / 2;
  const cx = Math.min(hx, Math.max(-hx, x));
  const cz = Math.min(hz, Math.max(-hz, z));
  return { x: cx, z: cz, off: cx !== x || cz !== z };
}

export function insideBaseplate(box) {
  const hx = ((plate.none ? GROUND : plate.width) * STUD) / 2;
  const hz = ((plate.none ? GROUND : plate.depth) * STUD) / 2;
  return box.min.x >= -hx - EPSILON && box.max.x <= hx + EPSILON
    && box.min.z >= -hz - EPSILON && box.max.z <= hz + EPSILON;
}

/**
 * Where a part goes when it is put at (x, z) on a surface at height `surface` (LDraw y of the top
 * face it stands on: 0 for the baseplate, a part's position.y for its top), and whether it may:
 * { position, box, valid, reason }. `others` are the boxes of the parts already there. `studs` are
 * the studs of the part below in model coordinates, when its file says where they are (#161): the
 * part goes on them, and on a part without studs on top (a tile) it may not go.
 */
export function placement({ x, z, surface = 0, studs }, size, rotation, others = []) {
  const centre = studs?.length ? studCentre(x, z, size, rotation, studs) : snapCentre(x, z, size, rotation);
  const position = { x: centre.x, y: surface - size.h, z: centre.z };
  const box = partBox(size, position, rotation);
  let reason = '';
  if (studs && !studs.length) reason = t('snap.no_studs');
  else if (!insideBaseplate(box)) reason = t('snap.outside_baseplate');
  else if (others.some((other) => overlaps(box, other))) reason = t('snap.overlaps');
  return { position, box, valid: reason === '', reason };
}

/** The same part moved by whole studs (dx, dz), with the same checks as placement. */
export function moveBy(position, dx, dz, size, rotation, others = []) {
  return placement({ x: position.x + dx * STUD, z: position.z + dz * STUD, surface: position.y + size.h }, size, rotation, others);
}

/** True when two boxes' footprints share area (seen from above; touching edges do not count). */
const above = (a, b) => a.min.x < b.max.x - EPSILON && b.min.x < a.max.x - EPSILON && a.min.z < b.max.z - EPSILON && b.min.z < a.max.z - EPSILON;

/**
 * Where a group of parts lands when it is moved or turned as one (#210). `boxes` are the moving parts'
 * boxes already moved sideways (at their old heights); `others` the boxes of the parts that stay (one
 * may carry `bare: true`: nothing goes on its top, a tile). The moving parts are never ground for each
 * other, and the group keeps its shape: it goes down (or up) by one step `dy` for all of its parts.
 * With `drop` (a drag) it comes from above and lands on the highest surface under any of its parts;
 * without (keys, Turn) it slides at its height and settles on what is below it. Its lowest parts find
 * the place: { dy, boxes, valid, reason }.
 */
export function groupLanding(boxes, others = [], { drop = false } = {}) {
  let dy = Infinity;
  for (const b of boxes) {
    dy = Math.min(dy, -b.max.y); // the ground
    for (const o of others) if (above(b, o) && (drop || o.min.y >= b.max.y - EPSILON)) dy = Math.min(dy, o.min.y - b.max.y);
  }
  dy += 0; // never -0
  const moved = boxes.map((b) => ({ min: { ...b.min, y: b.min.y + dy }, max: { ...b.max, y: b.max.y + dy } }));
  // what it stands on: the ground, or the tops right under its parts
  const onGround = moved.some((b) => Math.abs(b.max.y) < EPSILON);
  const tops = others.filter((o) => moved.some((b) => above(b, o) && Math.abs(o.min.y - b.max.y) < EPSILON));
  let reason = '';
  if (!moved.every(insideBaseplate)) reason = t('snap.outside_baseplate');
  else if (moved.some((b) => others.some((o) => overlaps(b, o)))) reason = t('snap.overlaps');
  else if (!onGround && tops.every((o) => o.bare)) reason = t('snap.no_studs');
  return { dy, boxes: moved, valid: reason === '', reason };
}

/**
 * True when a part's box stands on something (#236): on the ground, or on the top of one of `others`
 * right under its footprint. A place in the air (next to the side of a wall's upper brick) does not.
 */
export function standsOn(box, others = []) {
  if (Math.abs(box.max.y) < EPSILON) return true;
  return others.some((o) => Math.abs(o.min.y - box.max.y) < EPSILON && above(box, o));
}

/** True when two boxes are at most `gap` LDU apart seen from above (#236): a place right behind a wall. */
export function nextTo(a, b, gap = 2 * STUD) {
  const dx = Math.max(0, a.min.x - b.max.x, b.min.x - a.max.x);
  const dz = Math.max(0, a.min.z - b.max.z, b.min.z - a.max.z);
  return Math.hypot(dx, dz) <= gap + EPSILON;
}

/**
 * True when something closes a place off on the far side (#236): `box` moved `by` LDU along `dir` (the
 * finger's ray, seen from above) runs into one of `others`. The gap inside a wall has the back wall there;
 * the ground behind a lone tower has nothing.
 */
export function backed(box, dir, others = [], by = STUD) {
  const len = Math.hypot(dir.x, dir.z) || 1;
  const [dx, dz] = [(dir.x / len) * by, (dir.z / len) * by];
  const moved = { min: { x: box.min.x + dx, y: box.min.y, z: box.min.z + dz }, max: { x: box.max.x + dx, y: box.max.y, z: box.max.z + dz } };
  return others.some((o) => overlaps(moved, o));
}
