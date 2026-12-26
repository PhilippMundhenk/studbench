// Bars and clips (#167): a clip holds a bar (3.18 mm, radius 4 LDU) anywhere along it. Pure, tested in node.
//
// A bar is { kind: 'bar', gender: 'M', at, axis, span }: the middle of the part of the bar a clip can
// hold, the bar's direction and half that length. A clip is { kind: 'clip', gender: 'F', at, axis }: the
// middle of the bar it holds and the bar's direction.
//
// Where they come from (the LDraw parts library, CC BY 2.0 and CC BY 4.0, library.ldraw.org; listed in
// docs/SOURCES.md):
// - clips from the clip primitives: `clip1.dat` (vertical clip for flags) and `clip5.dat` hold a bar along
//   their Y axis through their origin (the flag 2335 has two on its pole's line, x = z = 0); `clip3.dat`
//   and `clip6.dat` (horizontal clips) hold it along their X axis 2 LDU below their origin (6019 and 61252:
//   the clip's inner cylinders run along x at y = 2);
// - bars from a table (most bars are plain cylinders, as many other things are): the bars 87994 (3L) and
//   30374 (4L) along Y from y = 0; the handles of 2540 (along x at y = 2, z = -20, between its supports at
//   x = -9 and 9) and 60478 (along z at x = 30, y = 2).
// A part on a bar turns about it: Turn steps 22.5 degrees about a vertical bar (a flag round its pole).

import { rotationMatrix, turnOf } from './model.js';

const v = (x, y, z) => ({ x, y, z });
const X = v(1, 0, 0);
const Y = v(0, 1, 0);
const Z = v(0, 0, 1);
const bar = (at, axis, span) => ({ kind: 'bar', gender: 'M', at, axis, span });

/** Bars the files do not mark. */
export const BARS = Object.freeze({
  '87994.dat': [bar(v(0, 30, 0), Y, 30)], // bar 3L
  '30374.dat': [bar(v(0, 40, 0), Y, 40)], // bar 4L (lightsaber blade)
  '2540.dat': [bar(v(0, 2, -20), X, 6)], // plate 1 x 2 with handle on side
  '60478.dat': [bar(v(30, 2, 0), Z, 3)], // plate 1 x 2 with handle on end
});

/** The clip primitives: where the bar they hold is, in their own coordinates. */
const CLIPS = new Map([
  ['clip1.dat', { at: v(0, 0, 0), axis: Y }],
  ['clip5.dat', { at: v(0, 0, 0), axis: Y }],
  ['clip3.dat', { at: v(0, 2, 0), axis: X }],
  ['clip6.dat', { at: v(0, 2, 0), axis: X }],
]);

/** The clip a primitive line gives, in its own coordinates, or null. */
export const clipOf = (name) => CLIPS.get(name) ?? null;

const round = (n) => Math.round(n * 1000) / 1000 + 0;
const tidy = (p) => v(round(p.x), round(p.y), round(p.z));
const apply = (m, p) => v(m[0] * p.x + m[1] * p.y + m[2] * p.z, m[3] * p.x + m[4] * p.y + m[5] * p.z, m[6] * p.x + m[7] * p.y + m[8] * p.z);
const add = (a, b) => v(a.x + b.x, a.y + b.y, a.z + b.z);
const sub = (a, b) => v(a.x - b.x, a.y - b.y, a.z - b.z);
const scale = (a, s) => v(a.x * s, a.y * s, a.z * s);
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const len = (a) => Math.sqrt(dot(a, a));
const unit = (a) => scale(a, 1 / (len(a) || 1));
const parallel = (a, b) => Math.abs(Math.abs(dot(unit(a), unit(b))) - 1) < 1e-3;

const ORIENTATIONS = [];
for (let tilt = 0; tilt < 6; tilt += 1) for (let rotation = 0; rotation < 4; rotation += 1) ORIENTATIONS.push({ rotation, tilt });

/** The point of a bar ({ at, axis, span } in model coordinates) nearest to a ray, in steps of 2 LDU. */
export function nearestOnBar(b, ray) {
  const d = unit(b.axis);
  const r = unit(ray.dir);
  const w = sub(b.at, ray.origin);
  const [a, bb, c, dd, e] = [dot(d, d), dot(d, r), dot(r, r), dot(d, w), dot(r, w)];
  const den = a * c - bb * bb;
  let s = den > 1e-9 ? (bb * e - c * dd) / den : 0;
  s = Math.max(-(b.span ?? 0), Math.min(b.span ?? 0, Math.round(s / 2) * 2));
  return tidy(add(b.at, scale(d, s)));
}

/** The distance from a ray to a point. */
function rayDistance(ray, p) {
  const r = unit(ray.dir);
  const w = sub(p, ray.origin);
  return len(sub(w, scale(r, Math.max(0, dot(w, r)))));
}

/**
 * Where a part with the connectors `own` goes on a bar or into a clip near the pointer's ray: a clip on
 * the bar's point nearest the ray, or a bar's middle into the clip, the part turned (on its side if it
 * has to be) so that its bar or clip lines up; `roll` picks among the turns that do (Turn), `angle` turns
 * a part on a vertical bar about it. { position, rotation, swing, tilt, target, connector } or null.
 */
export function barPlacement({ own, targets, ray, roll = 0, angle = 0, radius = 16 }) {
  let best = null;
  for (const { id, connectors } of targets) {
    for (const t of connectors) {
      if (t.kind !== 'bar' && t.kind !== 'clip') continue;
      const point = t.kind === 'bar' ? nearestOnBar(t, ray) : t.at;
      const distance = rayDistance(ray, point);
      if (distance > radius) continue;
      for (const c of own) {
        if (!((c.kind === 'clip' && t.kind === 'bar') || (c.kind === 'bar' && t.kind === 'clip'))) continue;
        const ways = ORIENTATIONS.filter(({ rotation, tilt }) => parallel(apply(rotationMatrix(rotation, 0, tilt), c.axis), t.axis));
        if (!ways.length) continue; // no quarter turn lines it up
        let { rotation, tilt } = ways[((roll % ways.length) + ways.length) % ways.length];
        let swing = 0;
        // a part upright on a vertical bar turns about it by `angle`
        if (!tilt && angle && Math.abs(unit(t.axis).y) > 0.99) ({ rotation, swing } = turnOf(rotation * 90 + angle));
        const placed = apply(rotationMatrix(rotation, swing, tilt), c.at);
        const position = tidy(sub(point, placed));
        if (!best || distance < best.distance - 1e-6) best = { position, rotation, swing, tilt, target: id, connector: t, distance };
      }
    }
  }
  if (!best) return null;
  const { distance, ...result } = best; // eslint-disable-line no-unused-vars
  return result;
}

/** A bar or clip connector of a placed part in model coordinates. */
export function placedBarConnector(c, p) {
  const m = rotationMatrix(p.rotation ?? 0, p.swing ?? 0, p.tilt ?? 0, p.bend ?? 0, p.bendAxis ?? 'x');
  return { ...c, at: tidy(add(apply(m, c.at), p.position)), axis: tidy(apply(m, c.axis)) };
}

/**
 * The parts held by bars in clips (#167): [{ a, b }] for every clip whose point is on a bar of another part
 * (within 1 LDU of the bar's held stretch), their axes in line. `placed` are [{ id, connectors }] in
 * model coordinates.
 */
export function barJoints(placed) {
  const bars = placed.flatMap(({ id, connectors }) => connectors.filter((c) => c.kind === 'bar').map((c) => ({ id, c })));
  const out = new Map();
  for (const { id, connectors } of placed) {
    for (const clip of connectors.filter((c) => c.kind === 'clip')) {
      for (const { id: other, c } of bars) {
        if (other === id || !parallel(clip.axis, c.axis)) continue;
        const d = unit(c.axis);
        const w = sub(clip.at, c.at);
        const s = dot(w, d);
        if (Math.abs(s) > (c.span ?? 0) + 1 || len(sub(w, scale(d, s))) > 1) continue;
        const [a, b] = id < other ? [id, other] : [other, id];
        out.set(`${a} ${b}`, { a, b });
      }
    }
  }
  return [...out.values()];
}
