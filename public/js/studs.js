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
// holes. Duplo, Quatro, Scala and sideways or upside-down studs are left out (#166, #170).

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
  const tubes = [];
  let known = false;
  function stud(at, m) {
    known = true;
    const up = apply(m, { x: 0, y: 1, z: 0 });
    if (Math.abs(at.y) < 0.5 && up.y > 0.99 * Math.hypot(up.x, up.y, up.z)) top.push(tidy(at));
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
  return { top: once(top), tubes: once(tubes), known };
}
