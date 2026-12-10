// The LDraw parts library on disk, for the MCP server (#147): the same lookups as the browser
// (library.js `candidates`), the palette's index (part-index.js), the colours of LDConfig.ldr, and
// the size of a part from its geometry, the way the editor measures it (snap.js `sizeFromBox` of
// the part's bounding box). Only files below the library folder are read; nothing goes to the network.
import { readFile, readdir } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { candidates } from '../../public/js/library.js';
import { INDEX_FILE, indexLine, parseIndex } from '../../public/js/part-index.js';
import { sizeFromBox } from '../../public/js/snap.js';

const MAX_DEPTH = 24;

/** Text of a file below `root`, or null when it is not there (or would be outside the folder). */
async function readBelow(root, path) {
  const file = resolve(root, path);
  if (!file.startsWith(root + sep)) return null;
  try {
    return await readFile(file, 'utf8');
  } catch {
    return null;
  }
}

/** The colours of an LDConfig.ldr text: [{ code, name, rgb }] (rgb as "#RRGGBB"). */
export function parseColours(text) {
  const colours = [];
  for (const line of String(text ?? '').split(/\r\n|\r|\n/)) {
    const m = /^0\s+!COLOUR\s+(\S+)\s+CODE\s+(\d+)\s+VALUE\s+(#[0-9A-Fa-f]{6})/.exec(line.trim());
    if (m) colours.push({ code: Number(m[2]), name: m[1].replace(/_/g, ' '), rgb: m[3].toUpperCase() });
  }
  return colours;
}

const multiply = (a, b) => {
  const out = [];
  for (let r = 0; r < 3; r += 1) {
    for (let c = 0; c < 3; c += 1) out.push(a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]);
  }
  return out;
};
const apply = (m, t, v) => [0, 1, 2].map((r) => m[r * 3] * v[0] + m[r * 3 + 1] * v[1] + m[r * 3 + 2] * v[2] + t[r]);
const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1];

/**
 * Opens the library in `dir` (the folder with LDConfig.ldr, parts/ and p/). Reading is lazy and
 * cached: { dir, read(path), resolve(file), sizeOf(part), index(), colours(), hasPart(part) }.
 */
export function openLibrary(dir) {
  const root = resolve(dir);
  const texts = new Map();
  const sizes = new Map();
  let entries = null;
  let colours = null;

  const read = (path) => readBelow(root, path);

  /** The text of a part, sub-part or primitive by its LDraw name, or null. */
  async function resolvePath(fileName) {
    const key = fileName.replace(/\\/g, '/').toLowerCase();
    if (texts.has(key)) return texts.get(key);
    let text = null;
    for (const path of candidates(fileName)) {
      text = await read(path);
      if (text !== null) break;
    }
    texts.set(key, text);
    return text;
  }

  /** The bounding box of a file in LDraw coordinates, or null when it (or a sub-file) is missing. */
  async function boxOf(fileName) {
    const box = { min: { x: Infinity, y: Infinity, z: Infinity }, max: { x: -Infinity, y: -Infinity, z: -Infinity } };
    const grow = ([x, y, z]) => {
      box.min.x = Math.min(box.min.x, x); box.min.y = Math.min(box.min.y, y); box.min.z = Math.min(box.min.z, z);
      box.max.x = Math.max(box.max.x, x); box.max.y = Math.max(box.max.y, y); box.max.z = Math.max(box.max.z, z);
    };
    async function walk(name, matrix, offset, depth) {
      const text = await resolvePath(name);
      if (text === null) throw new Error(name);
      for (const raw of text.split(/\r\n|\r|\n/)) {
        const f = raw.trim().split(/\s+/);
        const type = f[0];
        if (type === '1' && f.length >= 15 && depth < MAX_DEPTH) {
          const n = f.slice(2, 14).map(Number);
          await walk(f.slice(14).join(' '), multiply(matrix, n.slice(3)), apply(matrix, offset, n.slice(0, 3)), depth + 1);
        } else if (type === '2' || type === '3' || type === '4' || type === '5') {
          const count = type === '3' ? 3 : type === '4' ? 4 : 2;
          for (let i = 0; i < count; i += 1) {
            const v = f.slice(2 + i * 3, 5 + i * 3).map(Number);
            if (v.length === 3 && v.every(Number.isFinite)) grow(apply(matrix, offset, v));
          }
        }
      }
    }
    try {
      await walk(fileName, IDENTITY, [0, 0, 0], 0);
    } catch {
      return null;
    }
    return Number.isFinite(box.min.x) ? box : null;
  }

  return {
    dir: root,
    read,
    resolve: resolvePath,
    boxOf,
    /** True when the library has the part. */
    async hasPart(part) {
      return (await resolvePath(part)) !== null;
    },
    /** { w, d, h } of a part (studs, studs, LDU), as the editor measures it; null when it is not in the library. */
    async sizeOf(part) {
      const key = part.toLowerCase();
      if (!sizes.has(key)) {
        const box = await boxOf(part);
        sizes.set(key, box ? sizeFromBox(box) : null);
      }
      return sizes.get(key);
    },
    /** The palette entries of the library ({ part, name, category }), from its index or made from parts/. */
    async index() {
      if (!entries) {
        let text = await read(INDEX_FILE);
        if (text === null) {
          const files = await readdir(join(root, 'parts')).then((all) => all.filter((f) => /\.dat$/i.test(f)), () => []);
          const lines = [];
          for (const file of files) lines.push(indexLine(file, (await read(`parts/${file}`)) ?? ''));
          text = lines.join('\n');
        }
        entries = parseIndex(text);
      }
      return entries;
    },
    /** The colours of LDConfig.ldr ([] when the library has none). */
    async colours() {
      colours ??= parseColours(await read('LDConfig.ldr'));
      return colours;
    },
  };
}
