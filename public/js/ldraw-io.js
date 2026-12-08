// Reading and writing LDraw model files (.ldr one model, .mpd several). Pure functions, no DOM,
// so they are tested in node. The model is the flat list of model.js: { part, colour, position,
// rotation }; this module turns it into LDraw lines and back.
//
// Writing: a title line, `0 Name:`, `0 Author:`, one type-1 line per part with the LDraw colour
// code and the rotation matrix. Reading is tolerant of other editors (LeoCAD, Studio, LDCad,
// LDView): any line ending, a BOM, comments, META lines and `0 FILE` blocks are accepted; the
// first file of an .mpd is the model and the sub-models it refers to are flattened into it.
// What cannot be placed (parts that are not plain parts, turns that are not a quarter turn around
// the vertical axis, direct colours) is returned in `skipped` with a reason, never dropped silently.
// Groups (#38) are LDraw submodels: an .mpd writes each group as its own `0 FILE` with the parts at
// their place in the model, referenced once from the main file without a move or turn; reading
// gives every part below a submodel the main file refers to that submodel's name as `group`
// (a submodel used twice becomes two groups, "Wheel" and "Wheel 2"). An .ldr has no groups.
import { rotationMatrix } from './model.js';

const MAX_DEPTH = 16;
const EPS = 0.001;
const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1];

/** A number as LDraw text: at most 4 decimals, no trailing zeros, no "-0". */
export function formatNumber(n) {
  const s = String(Math.round(n * 10000) / 10000);
  return s === '-0' ? '0' : s;
}

/** Title or name made safe for one LDraw line. */
function oneLine(text, fallback) {
  const s = String(text ?? '').replace(/\p{Cc}+/gu, ' ').replace(/\s+/g, ' ').trim();
  return s || fallback;
}

/** A file name from a model name: `Red house` -> `Red-house.ldr`. */
export function ldrFileName(modelName, ext = 'ldr') {
  const base = String(modelName ?? '').trim().replace(/[^\w.-]+/g, '-').replace(/^[-.]+|-+$/g, '').slice(0, 60);
  return `${base || 'model'}.${ext}`;
}

/** The type-1 lines of the parts. */
export function partLines(parts) {
  return parts.map((p) => {
    const { x, y, z } = p.position;
    return ['1', p.colour, x, y, z, ...rotationMatrix(p.rotation), p.part].map((v) => (typeof v === 'number' ? formatNumber(v) : v)).join(' ');
  });
}

function body(parts, { name, author }, fileName) {
  return [
    `0 ${oneLine(name, 'Untitled model')}`,
    `0 Name: ${fileName}`,
    `0 Author: ${oneLine(author, 'Unknown')}`,
    '0 // Created with Studbench',
    '',
    ...partLines(parts),
  ];
}

/** An .ldr file: one model. */
export function writeLdr(parts, { name = '', author = '' } = {}) {
  return `${body(parts, { name, author }, ldrFileName(name)).join('\n')}\n`;
}

/** The submodel file names of groups: unique, never the main file's name. */
export function groupFileNames(groups, mainFile) {
  const taken = new Set([mainFile.toLowerCase()]);
  const names = new Map();
  for (const group of groups) {
    const base = ldrFileName(group).replace(/\.ldr$/, '');
    let file = `${base}.ldr`;
    for (let n = 2; taken.has(file.toLowerCase()); n += 1) file = `${base}-${n}.ldr`;
    taken.add(file.toLowerCase());
    names.set(group, file);
  }
  return names;
}

/** An .mpd file: the model as the first (main) file of a multi-part document, its groups as submodels. */
export function writeMpd(parts, { name = '', author = '' } = {}) {
  const fileName = ldrFileName(name);
  const groups = [...new Set(parts.map((p) => p.group).filter(Boolean))];
  const files = groupFileNames(groups, fileName);
  const loose = parts.filter((p) => !p.group);
  const lines = ['0 FILE ' + fileName, ...body(loose, { name, author }, fileName)];
  for (const group of groups) lines.push(`1 16 0 0 0 ${IDENTITY.join(' ')} ${files.get(group)}`);
  lines.push('0 NOFILE');
  for (const group of groups) {
    const file = files.get(group);
    lines.push(`0 FILE ${file}`, `0 ${oneLine(group, 'Group')}`, `0 Name: ${file}`, `0 Author: ${oneLine(author, 'Unknown')}`, '',
      ...partLines(parts.filter((p) => p.group === group)), '0 NOFILE');
  }
  return `${lines.join('\n')}\n`;
}

// ---- reading ----

const multiply = (a, b) => {
  const out = [];
  for (let r = 0; r < 3; r += 1) {
    for (let c = 0; c < 3; c += 1) out.push(a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]);
  }
  return out;
};

const apply = (m, t, v) => [0, 1, 2].map((r) => m[r * 3] * v[0] + m[r * 3 + 1] * v[1] + m[r * 3 + 2] * v[2] + t[r]);

/** Quarter turns (0 to 3) for a matrix, or -1 when it is not one of the four turns around Y. */
export function turnsOf(matrix) {
  for (let turns = 0; turns < 4; turns += 1) {
    const ref = rotationMatrix(turns);
    if (ref.every((v, i) => Math.abs(v - matrix[i]) < EPS)) return turns;
  }
  return -1;
}

const round = (n) => Math.round(n * 10000) / 10000;
const key = (name) => name.replace(/\\/g, '/').toLowerCase();

function splitFiles(lines) {
  const files = [];
  let current = null;
  lines.forEach((text, index) => {
    const line = text.trim();
    const m = /^0\s+FILE\s+(.+)$/i.exec(line);
    if (m) {
      current = { name: m[1].trim(), lines: [] };
      files.push(current);
      return;
    }
    if (/^0\s+NOFILE\b/i.test(line)) {
      current = null;
      return;
    }
    if (!current) {
      if (!line) return;
      current = { name: '', lines: [] };
      files.push(current);
    }
    current.lines.push({ text: line, number: index + 1 });
  });
  return files;
}

const META = /^(Name:|Author:|!|\/\/|STEP\b|ROTSTEP\b|SAVE\b|CLEAR\b|PAUSE\b|BFC\b|FILE\b|NOFILE\b|WRITE\b|PRINT\b)/i;

function header(file) {
  let title = '';
  let name = '';
  let author = '';
  for (const { text } of file.lines) {
    const m = /^0\s*(.*)$/.exec(text);
    if (!m) continue;
    const rest = m[1].trim();
    if (/^Name:/i.test(rest)) name ||= rest.slice(5).trim();
    else if (/^Author:/i.test(rest)) author ||= rest.slice(7).trim();
    else if (rest && !META.test(rest)) title ||= rest;
  }
  return { title, name, author };
}

/**
 * Reads LDraw text. Returns { name, author, parts, skipped, submodels } where parts are
 * { part, colour, position, rotation } ready for Model.add, and skipped are
 * { line, part, reason } for lines that could not be placed.
 */
export function parseLdraw(text) {
  const lines = String(text ?? '').replace(/^\u{FEFF}/u, '').split(/\r\n|\r|\n/);
  const files = splitFiles(lines);
  const skipped = [];
  const parts = [];
  if (!files.length) return { name: '', author: '', parts, skipped, submodels: 0 };
  const byName = new Map(files.filter((f) => f.name).map((f) => [key(f.name), f]));
  const main = files[0];
  const info = header(main);

  const groupCount = new Map();
  function groupName(sub) {
    const base = oneLine(header(sub).title || sub.name.replace(/\.(ldr|mpd|dat)$/i, ''), 'Group');
    const n = (groupCount.get(base) ?? 0) + 1;
    groupCount.set(base, n);
    return n === 1 ? base : `${base} ${n}`;
  }

  function walk(file, matrix, offset, inherited, depth, trail, group) {
    for (const { text: line, number } of file.lines) {
      if (!/^1\s/.test(line)) continue;
      const f = line.split(/\s+/);
      const nums = f.slice(1, 14).map(Number);
      if (f.length < 15 || nums.some((n) => !Number.isFinite(n))) {
        skipped.push({ line: number, part: f.slice(14).join(' '), reason: 'the line is not a valid part line' });
        continue;
      }
      const name = f.slice(14).join(' ');
      const [colour, ...rest] = nums;
      const m = rest.slice(3);
      const at = apply(matrix, offset, rest.slice(0, 3));
      const world = multiply(matrix, m);
      const effective = colour === 16 ? inherited : colour;
      const sub = byName.get(key(name));
      if (sub) {
        if (depth >= MAX_DEPTH || trail.has(sub)) {
          skipped.push({ line: number, part: name, reason: 'the sub-model contains itself' });
        } else {
          walk(sub, world, at, effective, depth + 1, new Set([...trail, sub]), group ?? groupName(sub));
        }
        continue;
      }
      const reason = problem(name, effective, world);
      if (reason) {
        skipped.push({ line: number, part: name, reason });
        continue;
      }
      parts.push({
        part: key(name).endsWith('.dat') ? key(name) : `${key(name)}.dat`,
        colour: effective,
        position: { x: round(at[0]), y: round(at[1]), z: round(at[2]) },
        rotation: turnsOf(world),
        ...(group ? { group } : {}),
      });
    }
  }

  walk(main, IDENTITY, [0, 0, 0], 16, 0, new Set([main]), null);
  return {
    name: info.title || info.name.replace(/\.(ldr|mpd|dat)$/i, '') || main.name.replace(/\.(ldr|mpd|dat)$/i, ''),
    author: info.author,
    parts,
    skipped,
    submodels: files.length - 1,
  };
}

function problem(name, colour, matrix) {
  const n = key(name);
  if (/\.(ldr|mpd)$/.test(n)) return 'it refers to a model file that is not in this file';
  if (n.includes('/') || !/^[\w-]+(\.dat)?$/.test(n)) return 'it is a sub-part or primitive, not a part to place';
  if (!Number.isInteger(colour) || colour < 0 || colour > 511) return 'it has a direct colour, which Studbench does not read yet';
  if (turnsOf(matrix) < 0) return 'it is turned in a way Studbench cannot show yet (only 90 degree turns around the vertical axis)';
  return '';
}
