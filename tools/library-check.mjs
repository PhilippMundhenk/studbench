// The library check (#201): reads an unpacked LDraw parts library (the official complete.zip) and reports,
// for every part that is not printed, moved, an alias or obsolete, the families of connections Studbench
// finds, and the parts in the groups kids use that have none at all. Markdown on stdout; never fails.
//   node tools/library-check.mjs <path to the ldraw folder>
// The library is only read here, in CI; nothing of it is kept or published but the part numbers.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { FAMILIES, connectorsOf } from '../public/js/connections.js';
import { partNames, studsFromLdraw } from '../public/js/studs.js';
import { groupOf } from '../public/js/part-groups.js';

const root = process.argv[2];
const KID_GROUPS = new Set(['bricks', 'plates', 'tiles', 'slopes', 'round', 'wheels', 'windows', 'figures', 'technic', 'shapes']);

function read(name) {
  for (const dir of ['parts', 'p']) {
    const file = join(root, dir, name.replace(/\\/g, '/'));
    if (existsSync(file)) return readFileSync(file, 'utf8');
  }
  return '';
}

/** The part's file and the files it is drawn with, as the editor reads them (editor.js readConnectors). */
function filesOf(text) {
  const files = new Map();
  let next = partNames(text);
  for (let depth = 0; next.length && depth < 4; depth += 1) {
    const found = [];
    for (const name of next.filter((n) => !files.has(n))) {
      files.set(name, read(name));
      found.push(...partNames(files.get(name)));
    }
    next = found;
  }
  return files;
}

export function checkPart(part, text) {
  const files = filesOf(text);
  const subparts = new Map([...files].filter(([n]) => n.startsWith('s/')));
  const connectors = connectorsOf(part, text, subparts);
  const studs = studsFromLdraw(text, files);
  const families = new Set(FAMILIES.filter((f) => connectors.some((c) => f.kinds.includes(c.kind))).map((f) => f.name));
  if (studs.top.length || studs.tubes.length) families.add('studs');
  if (studs.side.length) families.add('side studs');
  return families;
}

function main() {
  const counts = new Map(FAMILIES.map((f) => [f.name, 0]));
  const none = [];
  let checked = 0;
  for (const file of readdirSync(join(root, 'parts')).filter((f) => f.endsWith('.dat')).sort()) {
    const text = readFileSync(join(root, 'parts', file), 'utf8');
    const name = (text.split(/\r?\n/, 1)[0] ?? '').replace(/^0\s+/, '').trim();
    const category = /^0\s+!CATEGORY\s+(.+)$/m.exec(text)?.[1]?.trim() ?? '';
    if (/^[~=_|]/.test(name) || /\b(pattern|sticker|obsolete)\b/i.test(name) || /^\d+[a-z]?p[\da-z]+\.dat$/i.test(file)) continue;
    checked += 1;
    const families = checkPart(file.toLowerCase(), text);
    for (const f of families) counts.set(f, (counts.get(f) ?? 0) + 1);
    const group = groupOf({ part: file, name, category });
    if (!families.size && KID_GROUPS.has(group)) none.push(`${file.replace(/\.dat$/, '')} (${name}, ${group})`);
  }
  const lines = [
    '## Parts and their connections',
    '',
    `${checked} parts checked (not printed, moved, aliases or obsolete).`,
    '',
    '| Family | Parts |', '| --- | ---: |',
    ...[...counts].map(([f, n]) => `| ${f} | ${n} |`),
    '',
    `## Parts without connections in the groups kids use (${none.length})`,
    '',
    ...(none.length ? none.map((p) => `- ${p}`) : ['None.']),
  ];
  console.log(lines.join('\n'));
}

if (process.argv[1] === import.meta.filename) {
  try { main(); } catch (err) { console.log(`The library check could not run: ${err.message}`); }
}
