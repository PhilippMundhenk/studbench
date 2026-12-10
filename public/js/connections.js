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
// Snapping: when a part with connectors is placed or moved near a connector of a part in the model
// that fits (a pin or an axle into a round hole, an axle into an axle hole, a hinge top onto a hinge
// base), the two connectors are put on each other with their axes in line. Parts turn only by
// quarter turns about the vertical axis, so a connector fits when that makes the axes parallel.
import { rotationMatrix, normalizeRotation } from './model.js';

const EPS = 0.01;
export const SEGMENT = 20;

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
  '3709b.dat': holesAt([-20, 0, 20], 4), // Technic plate 2 x 4 with holes
  '3738.dat': holesAt([-60, -40, -20, 0, 20, 40, 60], 4), // Technic plate 2 x 8 with holes
  '3937.dat': [{ kind: 'hinge', gender: 'F', at: v(0, 10, 0), axis: X }], // hinge brick 1 x 2 base
  '3938.dat': [{ kind: 'hinge', gender: 'M', at: v(0, 10, 0), axis: X }], // hinge brick 1 x 2 top plate
});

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

/**
 * The connectors in a part's LDraw text, with its sub-parts from `files` (lower-case name with "/" ->
 * text). Returns [] when the file has no connection data.
 */
export function connectorsFromLdraw(text, files = new Map()) {
  const found = [];
  const ends = [];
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
      const axis = unit(apply(m, Y));
      if (HOLES.has(name)) found.push({ kind: 'round', gender: 'F', at, axis });
      else if (name === 'peghole.dat') ends.push({ at, axis });
      else if (files.has(name) && depth < 8) walk(files.get(name), m, at, depth + 1);
    }
  }
  walk(text, IDENTITY, v(0, 0, 0), 0);
  // two ends of a peg hole on one line, at most a stud apart, are one hole between them
  const used = new Set();
  ends.forEach((a, i) => {
    if (used.has(i)) return;
    const j = ends.findIndex((b, k) => k > i && !used.has(k) && parallel(a.axis, b.axis) && length(sub(b.at, a.at)) <= SEGMENT + EPS
      && length(cross(sub(b.at, a.at), a.axis)) < EPS);
    if (j >= 0) used.add(j);
    found.push({ kind: 'round', gender: 'F', at: j >= 0 ? scale(add(a.at, ends[j].at), 0.5) : a.at, axis: a.axis });
  });
  return found.map((c) => ({ ...c, at: tidy(c.at), axis: tidy(c.axis) }));
}

/** The connectors of a part: from its LDraw data, else from the table, else none. */
export function connectorsOf(part, text, files) {
  const own = connectorsFromLdraw(text, files);
  return own.length ? own : (CURATED[String(part).toLowerCase()] ?? []);
}

/** True when the axes are parallel (either way). */
export function parallel(a, b) {
  return length(cross(unit(a), unit(b))) < EPS;
}

/** True when a male and a female connector fit each other. */
export function fits(a, b) {
  if (a.gender === b.gender) return false;
  const [m, f] = a.gender === 'M' ? [a, b] : [b, a];
  if (m.kind === 'hinge' || f.kind === 'hinge') return m.kind === f.kind;
  if (f.kind === 'round') return m.kind === 'round' || m.kind === 'axle';
  return m.kind === 'axle' && f.kind === 'axle';
}

/** A connector of a part turned by quarter turns about Y and moved to `position`. */
export function placeConnector(c, rotation, position = v(0, 0, 0)) {
  const m = rotationMatrix(rotation);
  return { ...c, at: tidy(add(apply(m, c.at), position)), axis: tidy(apply(m, c.axis)) };
}

/** The connectors of a placed part ({ position, rotation }) in model coordinates. */
export const placedConnectors = (list, p) => list.map((c) => placeConnector(c, p.rotation, p.position));

/** The distance from a point to a ray { origin, dir }. */
export function rayDistance(ray, point) {
  const dir = unit(ray.dir);
  const d = sub(point, ray.origin);
  const t = Math.max(0, dot(d, dir));
  return length(sub(d, scale(dir, t)));
}

export const RADIUS = 16;

/**
 * Where a part with the connectors `own` goes to connect to a connector near the pointer's ray:
 * { position, rotation, target, connector } or null. `targets` are [{ id, connectors }] of nearby
 * parts in model coordinates. The turn `rotation` is kept when it fits, else the next one that does;
 * of the two ends of a pin, the one that leaves the rest of the part towards the viewer is used.
 */
export function connectionPlacement({ own, rotation = 0, targets, ray, radius = RADIUS }) {
  let best = null;
  for (const { id, connectors } of targets) {
    for (const t of connectors) {
      const distance = rayDistance(ray, t.at);
      if (distance > radius) continue;
      for (let k = 0; k < 4; k += 1) {
        const turn = normalizeRotation(rotation + k);
        for (const c of own) {
          if (!fits(c, t)) continue;
          const placed = placeConnector(c, turn);
          if (!parallel(placed.axis, t.axis)) continue;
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

function less(a, b) {
  for (let i = 0; i < a.length; i += 1) {
    if (Math.abs(a[i] - b[i]) > EPS) return a[i] < b[i];
  }
  return false;
}
