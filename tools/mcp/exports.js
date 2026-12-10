// The text exports of the MCP server's export tool (#147): LDraw (.ldr, .mpd, ldraw-io.js), a parts
// list as CSV and a BrickLink wanted list (XML). Pure.
//
// Compliance (docs/SOURCES.md): the parts list uses LDraw part numbers and LDraw colour codes only,
// never Rebrickable's id map (Rebrickable's terms, §5.4, keep its content away from AI use). The
// BrickLink XML is a file for the user to upload on bricklink.com; nothing is fetched from BrickLink.
// It uses LDraw part numbers (the same as BrickLink's for most common parts) and BrickLink's colour
// numbers for the palette's twelve colours (public facts, typed in by hand); other colours are
// left out and named in `notes`.
import { writeLdr, writeMpd, ldrFileName } from '../../public/js/ldraw-io.js';
import { aggregateParts } from '../../public/js/moc-export.js';
import { COLOURS } from '../../public/js/palette.js';

/** LDraw colour code -> BrickLink colour number, for the palette's colours. */
export const BRICKLINK_COLOURS = Object.freeze({ 0: 11, 1: 7, 2: 6, 4: 5, 14: 3, 15: 1, 19: 2, 25: 4, 27: 34, 70: 88, 71: 86, 72: 85 });

export const FORMATS = Object.freeze({
  ldr: { ext: 'ldr', mime: 'text/plain' },
  mpd: { ext: 'mpd', mime: 'text/plain' },
  csv: { ext: 'csv', mime: 'text/csv' },
  bricklink: { ext: 'xml', mime: 'application/xml' },
  pdf: { ext: 'pdf', mime: 'application/pdf' },
});

const counted = (parts) => aggregateParts(parts.map((p) => ({ part: p.part.replace(/\.dat$/, ''), color: p.colour, count: 1 })));

const csvField = (value) => {
  const s = String(value);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** The parts list: LDraw part, LDraw colour code, colour name, count. */
export function partsCsv(parts) {
  const name = (code) => COLOURS.find((c) => c.code === Number(code))?.name ?? '';
  const rows = counted(parts).map((r) => [r.part, r.color, name(r.color), r.quantity].map(csvField).join(','));
  return `${['Part,Colour,Colour name,Quantity', ...rows].join('\n')}\n`;
}

const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** A BrickLink wanted list: { text, notes }. */
export function bricklinkXml(parts) {
  const items = [];
  const notes = [];
  for (const r of counted(parts)) {
    const colour = BRICKLINK_COLOURS[r.color];
    if (colour === undefined) {
      notes.push(`${r.quantity} x ${r.part} in LDraw colour ${r.color}: no BrickLink colour known, left out`);
      continue;
    }
    items.push(`  <ITEM>\n    <ITEMTYPE>P</ITEMTYPE>\n    <ITEMID>${xml(r.part)}</ITEMID>\n    <COLOR>${colour}</COLOR>\n    <MINQTY>${r.quantity}</MINQTY>\n  </ITEM>`);
  }
  return { text: `<INVENTORY>\n${items.join('\n')}${items.length ? '\n' : ''}</INVENTORY>\n`, notes };
}

/** A text export: { fileName, mime, text, notes }; `format` one of ldr, mpd, csv, bricklink. */
export function textExport(format, { name, author = '', parts, baseplate = null, origin = null }) {
  const meta = { name, author, baseplate, origin }; // somebody else's model keeps its header (#149)
  const base = ldrFileName(name).replace(/\.ldr$/, '');
  if (format === 'ldr') {
    return { fileName: `${base}.ldr`, mime: 'text/plain', text: writeLdr(parts, meta), notes: parts.some((p) => p.group) || origin?.blocks?.length ? ['An .ldr has no groups or embedded files; use mpd to keep them.'] : [] };
  }
  if (format === 'mpd') return { fileName: `${base}.mpd`, mime: 'text/plain', text: writeMpd(parts, meta), notes: [] };
  if (format === 'csv') return { fileName: `${base}-parts.csv`, mime: 'text/csv', text: partsCsv(parts), notes: [] };
  const { text, notes } = bricklinkXml(parts);
  return { fileName: `${base}-bricklink.xml`, mime: 'application/xml', text, notes };
}
