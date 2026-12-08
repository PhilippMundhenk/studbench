// The index of the loaded parts library for the palette (#90). Pure, tested in node.
//
// One line per file in parts/ (not sub-parts or primitives): "file<TAB>description<TAB>!CATEGORY<TAB>!LDRAW_ORG
// type". The container writes it as ldraw/studbench-parts.tsv when it unpacks the library
// (docker/ldraw-index.sh); for a complete.zip opened in the browser it is made from the ZIP. Following LDraw's
// conventions, the palette leaves out aliases (`=`), physical colours (`_`), obsolete and moved parts (`~`,
// "Moved to"), and parts whose !LDRAW_ORG type is not a part; a part's category is its !CATEGORY, else the
// first word of its description.

export const INDEX_FILE = 'studbench-parts.tsv';
const HIDDEN_TYPES = /alias|physical_colour|subpart|primitive|helper/i;
const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/** The fields of one part file's header lines: { description, category, type }. */
export function headerOf(text) {
  const lines = String(text ?? '').replace(/^\u{FEFF}/u, '').split(/\r\n|\r|\n/, 40);
  const description = (lines[0] ?? '').replace(/^0\s*/, '').trim();
  let category = '';
  let type = '';
  for (const raw of lines.slice(1)) {
    const line = raw.trim();
    const cat = /^0\s+!CATEGORY\s+(.+)$/i.exec(line);
    if (cat) category ||= cat[1].trim();
    const org = /^0\s+!LDRAW_ORG\s+(.+)$/i.exec(line);
    if (org) type ||= org[1].trim();
  }
  return { description, category, type };
}

/** One index line for a part file. */
export const indexLine = (file, text) => {
  const { description, category, type } = headerOf(text);
  return [file, description, category, type].map((f) => String(f).replace(/[\t\r\n]+/g, ' ')).join('\t');
};

/** A palette entry { part, name, category } for an index line, or null when the palette leaves it out. */
export function entryOf(line) {
  const [file = '', description = '', category = '', type = ''] = line.split('\t');
  const part = file.trim().replace(/\\/g, '/').split('/').pop().toLowerCase();
  if (!/^[\w-]+\.dat$/.test(part)) return null;
  const name = description.replace(/\s+/g, ' ').trim();
  if (!name || /^[~=_|]/.test(name) || /^moved to\b/i.test(name) || HIDDEN_TYPES.test(type)) return null;
  return { part, name, category: category.trim() || name.split(' ')[0] };
}

/** The palette entries of an index text, unique and sorted by category and name. */
export function parseIndex(text) {
  const byPart = new Map();
  for (const line of String(text ?? '').split(/\r\n|\r|\n/)) {
    const entry = line ? entryOf(line) : null;
    if (entry && !byPart.has(entry.part)) byPart.set(entry.part, entry);
  }
  return [...byPart.values()].sort((a, b) => collator.compare(a.category, b.category) || collator.compare(a.name, b.name));
}

/** The categories of the entries, sorted. */
export const categoriesOf = (entries) => [...new Set(entries.map((e) => e.category))].sort(collator.compare);

/**
 * The index of a library that can list its files (a complete.zip): reads the header of every part,
 * `step` at a time, and reports progress(done, total).
 */
export async function buildIndex(source, progress = () => {}, step = 16) {
  const files = source.list();
  const lines = [];
  for (let i = 0; i < files.length; i += step) {
    const batch = files.slice(i, i + step);
    const texts = await Promise.all(batch.map((f) => source.read(f).catch(() => '')));
    batch.forEach((f, n) => lines.push(indexLine(f.split('/').pop(), texts[n] ?? '')));
    progress(Math.min(i + step, files.length), files.length);
  }
  return lines.join('\n');
}
