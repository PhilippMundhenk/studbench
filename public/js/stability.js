// Stability check (#40): which parts float (no chain of stud connections down to the baseplate)
// and which joints are weak (two parts held together by a single stud, and something would fall
// off if it came loose). Pure: parts from model.js and their sizes, no DOM and no three.js.
//
// Two parts are connected when one stands directly on the other (the upper part's bottom is the
// lower part's top) and their footprints share at least one stud; when the lower part's studs are
// known from its file (#161), the studs of it under the upper part count (a tile has none, a slope
// only where its studs are); a part whose bottom is the
// baseplate's top (y = 0) is connected to the baseplate by every stud of its footprint. Parts held by a
// pin, a hub, a tyre seat or a frame (connections.js jointsOf, #160) are connected too, never weakly.
// A part on its side or upside down (#164) has no studs on top and no stud holes below.
import { STUD } from './coords.js';
import { orientedSize, partBox, placedStuds } from './snap.js';

const EPS = 0.5;
const PLATE = 0; // the baseplate's id in the graph

/** Studs two footprints share (boxes from snap.js partBox). */
export function sharedStuds(a, b) {
  const x = Math.min(a.max.x, b.max.x) - Math.max(a.min.x, b.min.x);
  const z = Math.min(a.max.z, b.max.z) - Math.max(a.min.z, b.min.z);
  return x > EPS && z > EPS ? Math.round(x / STUD) * Math.round(z / STUD) : 0;
}

/** How many of `studs` ({ x, z }) are under a box's footprint. */
export function studsUnder(box, studs) {
  return studs.filter((s) => s.x > box.min.x + EPS && s.x < box.max.x - EPS && s.z > box.min.z + EPS && s.z < box.max.z - EPS).length;
}

/**
 * The stud connections of the parts: [{ a, b, studs }] where a is the lower part's id (0 for the
 * baseplate) and b the upper part's. `sizeOf(part)` gives { w, d, h } or undefined (not loaded:
 * such parts are left out). Parts are sorted by height, so the work is about n log n plus the
 * pairs on the same level.
 */
export function connections(parts, sizeOf) {
  const items = parts.filter((p) => sizeOf(p.part)).map((p) => {
    const size = orientedSize(sizeOf(p.part), p.tilt ?? 0, p.bend ?? 0, p.bendAxis ?? 'x'); // a part on its side or bent has no studs on top and no holes below (#164, #165)
    return { id: p.id, box: partBox(size, p.position, p.rotation), studs: placedStuds(size, p), tilted: !!p.tilt || !!p.bend };
  });
  const byTop = new Map(); // rounded top y -> parts whose top is there
  for (const item of items) {
    const key = Math.round(item.box.min.y);
    if (!byTop.has(key)) byTop.set(key, []);
    byTop.get(key).push(item);
  }
  const edges = [];
  for (const upper of items) {
    if (upper.tilted) continue;
    const bottom = upper.box.max.y;
    if (Math.abs(bottom) < EPS) {
      edges.push({ a: PLATE, b: upper.id, studs: sharedStuds(upper.box, upper.box) });
      continue;
    }
    for (const lower of byTop.get(Math.round(bottom)) ?? []) {
      if (lower === upper || Math.abs(lower.box.min.y - bottom) > EPS) continue;
      const studs = lower.studs ? studsUnder(upper.box, lower.studs) : sharedStuds(upper.box, lower.box);
      if (studs > 0) edges.push({ a: lower.id, b: upper.id, studs });
    }
  }
  return edges;
}

/** The ids reached from the baseplate over the edges (an edge left out by `skip`). */
function reached(edges, skip = null) {
  const next = new Map();
  for (const e of edges) {
    if (e === skip) continue;
    for (const [from, to] of [[e.a, e.b], [e.b, e.a]]) {
      if (!next.has(from)) next.set(from, []);
      next.get(from).push(to);
    }
  }
  const seen = new Set([PLATE]);
  const todo = [PLATE];
  while (todo.length) {
    for (const to of next.get(todo.pop()) ?? []) {
      if (!seen.has(to)) {
        seen.add(to);
        todo.push(to);
      }
    }
  }
  return seen;
}

/**
 * The check: { floating: [id], weak: [{ a, b, falls: [id] }] }; `joints` ([{ a, b }]) are parts held
 * together by a connection other than studs. `floating` are parts with no
 * connection to the baseplate; a weak joint is a one-stud connection without which the parts in
 * `falls` would float (a or b among them). Parts whose size is unknown are not checked.
 */
export function checkStability(parts, sizeOf, joints = []) {
  const known = parts.filter((p) => sizeOf(p.part)).map((p) => p.id);
  const ids = new Set(known);
  const edges = [...connections(parts, sizeOf), ...joints.filter((j) => ids.has(j.a) && ids.has(j.b)).map((j) => ({ ...j, studs: Infinity }))];
  const held = reached(edges);
  const floating = known.filter((id) => !held.has(id));
  const weak = [];
  for (const edge of edges) {
    if (edge.studs !== 1 || !held.has(edge.b)) continue;
    const still = reached(edges, edge);
    const falls = known.filter((id) => held.has(id) && !still.has(id));
    if (falls.length) weak.push({ a: edge.a, b: edge.b, falls });
  }
  return { floating, weak };
}
