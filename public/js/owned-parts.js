// Owned parts from a Studstash parts-library export (#13). Pure functions, no DOM.
// Reads the two formats Studstash writes: Rebrickable CSV (Part, Color, Quantity) and
// BrickLink XML (ITEM with ITEMTYPE P, ITEMID, COLOR, MINQTY or QTY). Part numbers are
// those of the file (Rebrickable/BrickLink); mapping to LDraw ids is the caller's job.

export const MAX_ROWS = 10000;

/** BrickLink colour ids of the common colours, as Studstash exports them (name by id). */
export const BRICKLINK_COLOR_NAMES = {
  1: 'White', 2: 'Tan', 3: 'Yellow', 4: 'Orange', 5: 'Red', 6: 'Green', 7: 'Blue', 8: 'Brown',
  9: 'Light Gray', 10: 'Dark Gray', 11: 'Black', 12: 'Trans-Clear', 14: 'Trans-Dark Blue',
  15: 'Trans-Light Blue', 16: 'Trans-Neon Green', 17: 'Trans-Red', 18: 'Trans-Neon Orange',
  19: 'Trans-Yellow', 20: 'Trans-Green', 23: 'Pink', 24: 'Purple', 34: 'Lime', 36: 'Bright Green',
  42: 'Medium Blue', 48: 'Sand Green', 59: 'Dark Red', 63: 'Dark Blue', 68: 'Dark Orange',
  69: 'Dark Tan', 71: 'Magenta', 80: 'Dark Green', 85: 'Dark Bluish Gray', 86: 'Light Bluish Gray',
  88: 'Reddish Brown', 120: 'Dark Brown', 156: 'Medium Azure',
};

function splitCsvLine(line) {
  const out = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') quoted = false; else cur += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { out.push(cur); cur = ''; } else cur += c;
  }
  out.push(cur);
  return out;
}

function quantityOf(text) {
  const s = String(text ?? '').trim();
  return /^\d+$/.test(s) ? Number(s) : null;
}

function parseRebrickable(text) {
  const lines = text.split(/\r\n|\n|\r/).filter((l) => l.trim() !== '');
  const header = splitCsvLine(lines.shift() ?? '').map((h) => h.trim().toLowerCase());
  const at = (name) => header.indexOf(name);
  const [ip, ic, iq, is] = [at('part'), at('color'), at('quantity'), at('is spare')];
  if (ip < 0 || ic < 0 || iq < 0) throw new Error('Not a Rebrickable CSV parts list (columns Part, Color, Quantity)');
  return lines.map((line, n) => {
    const f = splitCsvLine(line);
    const quantity = quantityOf(f[iq]);
    const part = (f[ip] ?? '').trim();
    if (!part || quantity === null) throw new Error(`Line ${n + 2}: part or quantity is missing`);
    const spare = is >= 0 && ['true', '1', 'yes'].includes((f[is] ?? '').trim().toLowerCase());
    return { part, color: (f[ic] ?? '').trim(), quantity, spare };
  });
}

function unescapeXml(s) {
  return s.replace(/&(lt|gt|amp|quot|apos);/g, (_, e) => ({ lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" })[e]);
}

function parseBricklink(text) {
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw new Error('XML with a DOCTYPE is not accepted');
  const rows = [];
  for (const m of text.matchAll(/<ITEM>([\s\S]*?)<\/ITEM>/gi)) {
    const tag = (name) => {
      const t = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`, 'i').exec(m[1]);
      return t ? unescapeXml(t[1].trim()) : '';
    };
    if (tag('ITEMTYPE').toUpperCase() !== 'P') continue;
    const min = tag('MINQTY');
    const quantity = quantityOf(min !== '' ? min : tag('QTY'));
    const part = tag('ITEMID');
    if (!part || quantity === null) throw new Error(`Item ${rows.length + 1}: part or quantity is missing`);
    const bl = tag('COLOR');
    // colour is the BrickLink colour name when known, '' when the file has none or an unknown id
    rows.push({ part, color: BRICKLINK_COLOR_NAMES[Number(bl)] ?? '', quantity, spare: false });
  }
  return rows;
}

/**
 * Parses a Studstash parts export (format detected from the content).
 * @param {string} text file content
 * @returns {{part: string, color: string, quantity: number, spare: boolean}[]} one row per line
 *   (Rebrickable: `color` is the Rebrickable colour id as text; BrickLink: the colour name or '')
 * @throws {Error} with a readable reason when the file is not a parts list
 */
export function parseOwnedParts(text) {
  const raw = String(text ?? '');
  const clean = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
  const rows = clean.trimStart().startsWith('<') ? parseBricklink(clean) : parseRebrickable(clean);
  if (rows.length === 0) throw new Error('No parts found in the file');
  if (rows.length > MAX_ROWS) throw new Error(`Too many lines (at most ${MAX_ROWS})`);
  return rows;
}

/**
 * Owned counts per part number (colours summed, spare parts counted).
 * @returns {Map<string, number>}
 */
export function ownedByPart(rows) {
  const m = new Map();
  for (const r of rows) m.set(r.part, (m.get(r.part) ?? 0) + r.quantity);
  return m;
}

/** Owned counts per part and colour, key `part|color`. @returns {Map<string, number>} */
export function ownedByPartColor(rows) {
  const m = new Map();
  for (const r of rows) m.set(`${r.part}|${r.color}`, (m.get(`${r.part}|${r.color}`) ?? 0) + r.quantity);
  return m;
}

/**
 * Used vs. owned for a model.
 * @param {Map<string, number>} owned from ownedByPart
 * @param {{part: string, count: number}[]} used parts of the model (see docs/DESIGN.md, Model parts)
 * @returns {{part: string, used: number, owned: number, missing: number}[]} sorted by part number
 */
export function usedVsOwned(owned, used) {
  const totals = new Map();
  for (const u of used) totals.set(u.part, (totals.get(u.part) ?? 0) + u.count);
  return [...totals].sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true })).map(([part, n]) => {
    const have = owned.get(part) ?? 0;
    return { part, used: n, owned: have, missing: Math.max(0, n - have) };
  });
}

/** Whether a part number is in the owned list (for the palette filter). */
export function isOwned(owned, part) {
  return (owned.get(part) ?? 0) > 0;
}
