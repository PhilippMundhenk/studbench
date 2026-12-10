// A generated parts library with many simple parts (#154): a large Technic group for the picture tests
// and the picture benchmark, without the real LDraw library. Every part is a box of its own size; one
// part has a face in a fixed colour. LDConfig.ldr and the rest come from the fixture library.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FIXTURE_LIBRARY } from './zip.js';

const quad = (c, ...p) => `4 ${c} ${p.flat().join(' ')}`;
/** A box part w × h × d (LDraw units), its top in `top` (16: the main colour, or a fixed colour). */
export function boxPart(name, title, w, h, d, top = 16) {
  const v = (x, y, z) => [x, y, z];
  const [a, b, c, e] = [v(0, 0, 0), v(w, 0, 0), v(w, 0, d), v(0, 0, d)];
  const [f, g, i, j] = [v(0, h, 0), v(w, h, 0), v(w, h, d), v(0, h, d)];
  return [
    `0 ${title}`, `0 Name: ${name}`, '0 Author: Studbench test fixture', '0 !STUDBENCH FIXTURE generated stand-in, not an LDraw.org file',
    '0 !CATEGORY Technic', '',
    quad(top, a, b, c, e), quad(16, f, j, i, g), quad(16, a, f, g, b), quad(16, b, g, i, c), quad(16, c, i, j, e), quad(16, e, j, f, a),
    `2 24 ${[...a, ...b].join(' ')}`, `2 24 ${[...b, ...c].join(' ')}`, `2 24 ${[...c, ...e].join(' ')}`, `2 24 ${[...e, ...a].join(' ')}`,
  ].join('\n');
}

/** The parts of the generated library: gN.dat (N from 0), plus gfix.dat with a red top. */
export function manyParts(count) {
  const parts = new Map();
  for (let n = 0; n < count; n += 1) {
    const w = 20 + (n % 7) * 10;
    parts.set(`g${n}.dat`, { title: `Technic Beam ${String(n).padStart(4, '0')}`, text: boxPart(`g${n}.dat`, `Technic Beam ${n}`, w, 20 + (n % 3) * 8, 20 + (n % 5) * 10) });
  }
  parts.set('gfix.dat', { title: 'Technic Beam 0000 Printed Top', text: boxPart('gfix.dat', 'Technic Beam Printed Top', 40, 20, 20, 4) });
  return parts;
}

/**
 * Serves the generated library for page.route('**\/ldraw/**'): { handler, log, setTag }. `log` lists the part
 * files read; setTag() changes the library's ETag (a library update).
 */
export function manyPartsLibrary(count) {
  const parts = manyParts(count);
  const index = [...parts].map(([name, p]) => `${name}\t${p.title}\tTechnic\tPart`).join('\n');
  const log = [];
  let tag = '"many-1"';
  const handler = (route) => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname.replace(/^\/ldraw\//, ''));
    const headers = { etag: tag };
    if (path === 'studbench-parts.tsv') return route.fulfill({ status: 200, contentType: 'text/plain', headers, body: index });
    const name = /^parts\/(g\w*\.dat)$/.exec(path)?.[1];
    if (name && parts.has(name)) {
      log.push(name);
      return route.fulfill({ status: 200, contentType: 'text/plain', headers, body: parts.get(name).text });
    }
    try {
      return route.fulfill({ status: 200, contentType: 'text/plain', headers, body: readFileSync(join(FIXTURE_LIBRARY, path)) });
    } catch {
      return route.fulfill({ status: 404, body: 'Not found' });
    }
  };
  return { handler, log, setTag: (value) => { tag = value; }, count: parts.size };
}
