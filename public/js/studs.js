// Real studs and tubes from the part files (#161). Pure, tested in node.
//
// LDraw draws a part's studs and the tubes underneath with primitives (library.ldraw.org, CC BY 2.0 and
// CC BY 4.0): single studs `stud.dat`, `stud2.dat` (hollow), `stud-logo*.dat` …, groups `stug-AxB.dat`
// (studs), `stug2-AxB.dat` (hollow studs), `stug3-AxB.dat` and `stug4-AxB.dat` (tubes) with A rows along
// z and B columns along x, 20 LDU apart and centred on the group's origin, and tubes `stud3.dat`,
// `stud4*.dat`, `stud12.dat`, `stud16*.dat`, `stud18a.dat`. A stud stands up from y = 0 to y = -4 in its
// own coordinates, so a stud on top has its Y axis along +y.
//
// What Studbench takes from them: the studs on a part's top (y = 0, pointing up), and the tubes. Every
// stud on top in the library is drawn with these primitives, so a part whose file was read has the studs
// found there and no others: a tile (no stud primitive, often no primitive at all) takes nothing on top,
// a jumper's one stud sits half a stud off the grid, a slope takes parts only where its studs are. Only a
// part whose file cannot be read keeps the box rule of snap.js. The bottoms stay the box's grid of stud
// holes. Side studs (#166, a stud pointing sideways: headlight bricks, bricks with studs on a side,
// brackets) take a part on its side: its stud holes on them. Duplo, Quatro, Scala and upside-down studs
// are left out (#170).

const MALE = /^(stud|stud2|stud2a|studa|stud26|studel|studh|studhl|studhr|studp01|stud9|stud6|stud6a|stud10|stud13|stud15|stud17|stud17a|studx|studxa|stud-logo\d?|stud2-logo\d?)\.dat$/;
const TUBE = /^(stud3|stud3a|stud4[a-z\d]*|stud12|stud16[a-z]*|stud18a|stud21a|stud22a|stud23d?)\.dat$/;
const MALE_GROUP = /^stug(|2|10|15|el|p01)-(\d+)x(\d+)\.dat$/;
const TUBE_GROUP = /^stug(3|4)-(\d+)x(\d+)\.dat$/;
export const PITCH = 20;

/**
 * The files a part file refers to that may hold its studs: its sub-parts (`s\...`) and other parts it
 * is made of or points to (3665 is drawn by 3665a, a shortcut by its parts), not the primitives.
 */
export function partNames(text) {
  const names = new Set();
  for (const line of String(text ?? '').split(/\r\n|\r|\n/)) {
    const f = line.trim().split(/\s+/);
    if (f[0] !== '1' || f.length < 15) continue;
    const name = f.slice(14).join(' ').replace(/\\/g, '/').toLowerCase();
    if (/^s\//.test(name) || (/^\d+[a-z0-9-]*\.dat$/.test(name) && !/^\d+-\d/.test(name))) names.add(name);
  }
  return [...names];
}

import { rotationMatrix } from './model.js';

const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const apply = (m, p) => ({ x: m[0] * p.x + m[1] * p.y + m[2] * p.z, y: m[3] * p.x + m[4] * p.y + m[5] * p.z, z: m[6] * p.x + m[7] * p.y + m[8] * p.z });
const multiply = (a, b) => {
  const out = [];
  for (let r = 0; r < 3; r += 1) for (let c = 0; c < 3; c += 1) out.push(a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]);
  return out;
};
const round = (n) => Math.round(n * 1000) / 1000 + 0;
const tidy = (p) => ({ x: round(p.x), y: round(p.y), z: round(p.z) });

/** The places of a group's studs in its own coordinates: A rows along z, B columns along x. */
export function grid(rows, columns) {
  const out = [];
  for (let i = 0; i < rows; i += 1) for (let j = 0; j < columns; j += 1) out.push({ x: (j - (columns - 1) / 2) * PITCH, y: 0, z: (i - (rows - 1) / 2) * PITCH });
  return out;
}

/**
 * The studs and tubes of a part's LDraw text, with its sub-parts from `files` (lower-case name with "/"
 * -> text): { top, tubes, known }; `top` the studs on its top face (y = 0, pointing up), `tubes` every
 * tube, `known` whether the file has any stud or tube primitive at all.
 */
export function studsFromLdraw(text, files = new Map()) {
  const top = [];
  const side = [];
  const tubes = [];
  let known = false;
  function stud(at, m) {
    known = true;
    const up = apply(m, { x: 0, y: 1, z: 0 });
    const n = Math.hypot(up.x, up.y, up.z) || 1;
    if (Math.abs(at.y) < 0.5 && up.y > 0.99 * n) top.push(tidy(at));
    // a stud points away from its Y axis (it stands from y = 0 to -4): sideways when that is level
    else if (Math.abs(up.y) < 0.01 * n) side.push({ ...tidy(at), dir: tidy({ x: -up.x / n, y: 0, z: -up.z / n }) });
  }
  function walk(source, matrix, offset, depth) {
    for (const raw of String(source ?? '').split(/\r\n|\r|\n/)) {
      const f = raw.trim().split(/\s+/);
      if (f[0] !== '1' || f.length < 15) continue;
      const n = f.slice(2, 14).map(Number);
      if (n.some((x) => !Number.isFinite(x))) continue;
      const name = f.slice(14).join(' ').replace(/\\/g, '/').toLowerCase();
      const at = apply(matrix, { x: n[0], y: n[1], z: n[2] });
      const place = { x: at.x + offset.x, y: at.y + offset.y, z: at.z + offset.z };
      const m = multiply(matrix, n.slice(3));
      const male = MALE_GROUP.exec(name);
      const tube = TUBE_GROUP.exec(name);
      if (MALE.test(name)) stud(place, m);
      else if (TUBE.test(name)) { known = true; tubes.push(tidy(place)); }
      else if (male || tube) {
        const [rows, columns] = (male ?? tube).slice(2).map(Number);
        for (const p of grid(rows, columns)) {
          const q = apply(m, p);
          const s = { x: place.x + q.x, y: place.y + q.y, z: place.z + q.z };
          if (male) stud(s, m);
          else { known = true; tubes.push(tidy(s)); }
        }
      } else if (files.has(name) && depth < 8) walk(files.get(name), m, place, depth + 1);
    }
  }
  walk(text, IDENTITY, { x: 0, y: 0, z: 0 }, 0);
  const once = (list) => [...new Map(list.map((p) => [`${p.x} ${p.y} ${p.z}`, p])).values()];
  return { top: once(top), side: [...new Map(side.map((p) => [`${p.x} ${p.y} ${p.z}`, p])).values()], tubes: once(tubes), known };
}

// ---- side studs (#166) ----

const ORIENTATIONS = [];
for (let tilt = 0; tilt < 6; tilt += 1) for (let rotation = 0; rotation < 4; rotation += 1) ORIENTATIONS.push({ rotation, tilt, m: rotationMatrix(rotation, 0, tilt) });
const close = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 1;

/**
 * The four orientations ({ rotation, tilt }) in which a part's bottom faces back against a stud
 * pointing `dir`: its own down (+y) along -dir; Turn goes from one to the next (they roll about dir).
 */
export function facing(dir) {
  return ORIENTATIONS.filter(({ m }) => Math.abs(m[1] + dir.x) < 0.01 && Math.abs(m[4] + dir.y) < 0.01 && Math.abs(m[7] + dir.z) < 0.01)
    .map(({ rotation, tilt }) => ({ rotation, tilt }));
}

/** The stud holes under a part's footprint, in its own coordinates (its bottom at y = h). */
export function holes(size) {
  const out = [];
  for (let i = 0; i < size.w; i += 1) for (let j = 0; j < size.d; j += 1) out.push({ x: (i - (size.w - 1) / 2) * PITCH, y: size.h, z: (j - (size.d - 1) / 2) * PITCH });
  return out;
}

/** A placed part's side studs in model coordinates: [{ x, y, z, dir }]. */
export function placedSideStuds(side, p) {
  const m = rotationMatrix(p.rotation ?? 0, p.swing ?? 0, p.tilt ?? 0, p.bend ?? 0, p.bendAxis ?? 'x');
  return (side ?? []).map((s) => {
    const a = apply(m, s);
    return { ...tidy({ x: a.x + p.position.x, y: a.y + p.position.y, z: a.z + p.position.z }), dir: tidy(apply(m, s.dir)) };
  });
}

/**
 * Where a part of `size` goes on a side stud `stud` ({ x, y, z, dir } in model coordinates): on its
 * side, one of its stud holes on the stud, the `roll`-th of the four ways round, the hole that puts it
 * nearest to `near` (a point the pointer is at). { position, rotation, tilt }.
 */
export function onSideStud(stud, size, roll = 0, near = stud) {
  const ways = facing(stud.dir);
  const { rotation, tilt } = ways[((roll % ways.length) + ways.length) % ways.length];
  const m = rotationMatrix(rotation, 0, tilt);
  let best = null;
  for (const hole of holes(size)) {
    const h = apply(m, hole);
    const position = tidy({ x: stud.x - h.x, y: stud.y - h.y, z: stud.z - h.z });
    const middle = apply(m, { x: 0, y: size.h / 2, z: 0 });
    const d = Math.hypot(position.x + middle.x - near.x, position.y + middle.y - near.y, position.z + middle.z - near.z);
    if (!best || d < best.d - 1e-6) best = { position, d };
  }
  return { position: best.position, rotation, tilt };
}

/**
 * The parts held on side studs (#166): [{ a, b }] for every part whose stud hole sits on a side stud of
 * another part, its bottom facing the stud. `parts` are placed parts; `sideOf(part)` gives a part's
 * side studs, `sizeOf(part)` its upright size.
 */
export function sideJoints(parts, sideOf, sizeOf) {
  const studs = parts.flatMap((p) => placedSideStuds(sideOf(p.part), p).map((s) => ({ id: p.id, s })));
  if (!studs.length) return [];
  const out = new Map();
  for (const q of parts) {
    const size = sizeOf(q.part);
    if (!size || !q.tilt) continue; // only a part on its side sits on a side stud
    const m = rotationMatrix(q.rotation ?? 0, q.swing ?? 0, q.tilt, q.bend ?? 0, q.bendAxis ?? 'x');
    const down = { x: m[1], y: m[4], z: m[7] };
    for (const hole of holes(size)) {
      const h = apply(m, hole);
      const at = { x: h.x + q.position.x, y: h.y + q.position.y, z: h.z + q.position.z };
      for (const { id, s } of studs) {
        if (id === q.id || !close(at, s) || Math.abs(down.x + s.dir.x) + Math.abs(down.y + s.dir.y) + Math.abs(down.z + s.dir.z) > 0.03) continue;
        const [a, b] = id < q.id ? [id, q.id] : [q.id, id];
        out.set(`${a} ${b}`, { a, b });
      }
    }
  }
  return [...out.values()];
}
