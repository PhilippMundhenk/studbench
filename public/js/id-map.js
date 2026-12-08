// Mapping between LDraw and Rebrickable part numbers and colour ids (#32). Pure functions, no DOM.
// The data file (public/data/id-map.json) is shipped and refreshed with tools/update-id-map.mjs; see
// docs/ID-MAPPING.md for sources and licences.

/** LDraw colour codes that are not real colours. */
const SPECIAL_LDRAW = { 16: 'the colour of the part it sits in ("main colour")', 24: 'the edge colour' };

/**
 * @typedef {object} IdMapData
 * @property {[number, number, string][]} colors  [LDraw code, Rebrickable id, name]
 * @property {Record<string, string>} [parts]     LDraw part number -> Rebrickable part number, only where they differ
 */

/** Normalises an LDraw file name or number to a part number: `S\3001.DAT` -> `3001`. */
export function ldrawPartNumber(file) {
  const base = String(file ?? '').trim().split(/[\\/]/).pop().toLowerCase();
  return base.replace(/\.dat$/, '');
}

/** Colour name as compared between LDConfig and Rebrickable: case, `_`/`-`, gray/grey, `lt` ignored. */
function normName(name) {
  return String(name).toLowerCase().replace(/gray/g, 'grey').replace(/[-_]/g, ' ').replace(/\blt\b/g, 'light')
    .replace(/\s+/g, ' ').trim();
}

/** Reads `0 !COLOUR Name CODE n ...` lines of LDConfig.ldr. @returns {{code: number, name: string}[]} */
export function parseLdConfig(text) {
  const out = [];
  for (const m of String(text).matchAll(/^0\s+!COLOUR\s+(\S+)\s+CODE\s+(\d+)/gm)) out.push({ code: Number(m[2]), name: m[1].replace(/_/g, ' ') });
  return out;
}

/** Reads Rebrickable's colors.csv (id,name,...). @returns {{id: number, name: string}[]} */
export function parseRebrickableColors(text) {
  const [head, ...lines] = String(text).split(/\r\n|\n|\r/).filter((l) => l.trim() !== '');
  if (!/^id,name\b/i.test(head ?? '')) throw new Error('Not Rebrickable\'s colors.csv (columns id, name, ...)');
  return lines.map((l) => {
    const m = /^(-?\d+),("(?:[^"]|"")*"|[^,]*)/.exec(l);
    if (!m) throw new Error(`Cannot read the colour line: ${l.slice(0, 40)}`);
    return { id: Number(m[1]), name: m[2].replace(/^"|"$/g, '').replace(/""/g, '"') };
  }).filter((c) => c.id >= 0 && c.id !== 9999);
}

/**
 * Joins the two colour lists by name. `overrides` ({rebrickableId: ldrawCode}) wins over the name; a value of
 * null excludes a colour. Rebrickable colours without a partner are returned in `unmatched`.
 * @returns {{colors: [number, number, string][], unmatched: string[]}}
 */
export function buildColorTable(rebrickable, ldraw, overrides = {}) {
  const byName = new Map();
  for (const c of ldraw) if (!byName.has(normName(c.name))) byName.set(normName(c.name), c.code);
  const colors = [];
  const unmatched = [];
  for (const rb of rebrickable) {
    const code = rb.id in overrides ? overrides[rb.id] : byName.get(normName(rb.name));
    if (code === undefined || code === null) unmatched.push(`${rb.id} ${rb.name}`);
    else colors.push([code, rb.id, rb.name]);
  }
  return { colors: colors.sort((a, b) => a[0] - b[0] || a[1] - b[1]), unmatched };
}

// Rebrickable API use (#85): only targeted lookups of the part numbers a model or an import needs, never the
// whole parts list (Rebrickable: "If you just want a full list of all Sets/Parts/Minifigs/etc you must use the
// CSV files from the Downloads page instead"). The tool tools/update-id-map.mjs sends these requests with the
// user's own key, about one per second, and keeps the answers in a local cache.
export const API_PARTS = 'https://rebrickable.com/api/v3/lego/parts/';
export const LOOKUP_BATCH = 50;

/** The part numbers to look up: normalised, unique, without those already in `known` (a Set). */
export function lookupNumbers(numbers, known = new Set()) {
  return [...new Set([...numbers].map(ldrawPartNumber).filter((n) => n && !known.has(n)))].sort();
}

/** Batched lookups by part number (`part_nums=`), at most LOOKUP_BATCH numbers per request. */
export function partLookupUrls(numbers, base = API_PARTS) {
  const urls = [];
  for (let i = 0; i < numbers.length; i += LOOKUP_BATCH) {
    const batch = numbers.slice(i, i + LOOKUP_BATCH).map(encodeURIComponent).join(',');
    urls.push(`${base}?part_nums=${batch}&inc_part_details=1&inc_color_details=0&page_size=${LOOKUP_BATCH}`);
  }
  return urls;
}

/** The lookup of one LDraw number that is not a Rebrickable number (`ldraw_id=`). */
export const ldrawLookupUrl = (number, base = API_PARTS) => `${base}?ldraw_id=${encodeURIComponent(number)}&inc_part_details=1&inc_color_details=0`;

/** The part numbers a lookup answered for: Rebrickable numbers and the LDraw ids they list. */
export function answeredNumbers(results) {
  const out = new Set();
  for (const p of results ?? []) {
    if (p.part_num) out.add(String(p.part_num).toLowerCase());
    for (const id of p.external_ids?.LDraw ?? []) out.add(ldrawPartNumber(id));
  }
  return out;
}

/**
 * Reads one page of Rebrickable's /api/v3/lego/parts/ response (with external_ids) into LDraw -> Rebrickable
 * part numbers, only where they differ.
 */
export function partsFromApi(results) {
  const out = {};
  for (const p of results ?? []) {
    for (const id of p.external_ids?.LDraw ?? []) {
      const ld = ldrawPartNumber(id);
      if (ld && ld !== p.part_num && !(ld in out)) out[ld] = p.part_num;
    }
  }
  return out;
}

/**
 * Mapping object for the two directions.
 * @param {IdMapData} data
 */
export function createIdMap(data) {
  const toRb = new Map();
  const toLd = new Map();
  const names = new Map();
  for (const [ld, rb, name] of data?.colors ?? []) {
    if (!toRb.has(ld)) toRb.set(ld, rb);
    if (!toLd.has(rb)) toLd.set(rb, ld);
    names.set(rb, name);
  }
  const partsToRb = new Map(Object.entries(data?.parts ?? {}));
  const partsToLd = new Map();
  for (const [ld, rb] of partsToRb) if (!partsToLd.has(rb)) partsToLd.set(rb, ld);

  const byName = new Map();
  for (const [, rb, name] of data?.colors ?? []) if (!byName.has(normName(name))) byName.set(normName(name), rb);

  const colorNumber = (v) => (/^-?\d+$/.test(String(v ?? '').trim()) ? Number(v) : NaN);

  return {
    /** Rebrickable colour id for an LDraw code, or null when unknown. */
    rebrickableColor: (ldrawCode) => toRb.get(colorNumber(ldrawCode)) ?? null,
    /** LDraw colour code for a Rebrickable colour id, or null when unknown. */
    ldrawColor: (rebrickableId) => toLd.get(colorNumber(rebrickableId)) ?? null,
    /** Rebrickable colour id for a colour name (case, `-`/`_` and gray/grey ignored), or null. */
    colorIdByName: (name) => byName.get(normName(name)) ?? null,
    /** Colour name for a Rebrickable id, or null. */
    colorName: (rebrickableId) => names.get(colorNumber(rebrickableId)) ?? null,
    /** Rebrickable part number for an LDraw part (file name or number); equal numbers pass through. */
    rebrickablePart: (ldrawId) => {
      const ld = ldrawPartNumber(ldrawId);
      return ld === '' ? null : partsToRb.get(ld) ?? ld;
    },
    /** LDraw part number for a Rebrickable part number; equal numbers pass through. */
    ldrawPart: (rebrickableNumber) => {
      const rb = String(rebrickableNumber ?? '').trim().toLowerCase();
      return rb === '' ? null : partsToLd.get(rb) ?? rb;
    },
    get colorCount() { return toRb.size; },
  };
}

/** A plain-words sentence for an entry of `unknown` from the two mapping functions below. */
export function describeUnknown(u) {
  const n = u.count === 1 ? '1 piece' : `${u.count} pieces`;
  if (u.reason === 'part') return `A line without a part number (${n}) cannot be mapped.`;
  if (u.reason === 'main-colour') return `Part ${u.part}: ${n} still use LDraw colour ${u.colorCode}, which means ${SPECIAL_LDRAW[u.colorCode]}. Give them a real colour first.`;
  if (u.reason === 'rebrickable-colour') return `Part ${u.part}: ${n} in Rebrickable colour "${u.colorCode}", which has no LDraw colour in the mapping table.`;
  return `Part ${u.part}: ${n} in LDraw colour ${u.colorCode}, which has no Rebrickable colour in the mapping table.`;
}

/**
 * Model parts (LDraw numbers and colour codes) to ModelPart entries for moc-export.js (Rebrickable).
 * Pieces that cannot be mapped are not dropped silently: they are listed in `unknown`, with plain-words `messages`.
 * @param {ReturnType<typeof createIdMap>} map
 * @param {{part: string, color: string|number, count: number}[]} ldrawParts
 * @returns {{parts: {part: string, color: number, count: number}[], unknown: object[], messages: string[]}}
 */
export function mapLdrawToRebrickable(map, ldrawParts) {
  const parts = [];
  const unknown = [];
  for (const p of ldrawParts ?? []) {
    const part = map.rebrickablePart(p.part);
    const code = Number(p.color);
    const color = map.rebrickableColor(code);
    if (part === null) unknown.push({ part: '', colorCode: code, count: p.count, reason: 'part' });
    else if (color === null) unknown.push({ part, colorCode: code, count: p.count, reason: code in SPECIAL_LDRAW ? 'main-colour' : 'ldraw-colour' });
    else parts.push({ part, color, count: p.count });
  }
  return { parts, unknown, messages: unknown.map(describeUnknown) };
}

/**
 * Owned-parts rows (Rebrickable colour id as text, see owned-parts.js) to LDraw part numbers and colour codes.
 * Rows whose colour is empty (a BrickLink colour not in the list) or unknown are listed in `unknown`.
 * @returns {{rows: {part: string, color: number, quantity: number}[], unknown: object[], messages: string[]}}
 */
export function mapRebrickableToLdraw(map, rows) {
  const out = [];
  const unknown = [];
  for (const r of rows ?? []) {
    const part = map.ldrawPart(r.part);
    const color = map.ldrawColor(r.color);
    if (part === null) unknown.push({ part: '', colorCode: r.color, count: r.quantity, reason: 'part' });
    else if (color === null) unknown.push({ part, colorCode: r.color, count: r.quantity, reason: 'rebrickable-colour' });
    else out.push({ part, color, quantity: r.quantity });
  }
  return { rows: out, unknown, messages: unknown.map(describeUnknown) };
}

/**
 * Loads the shipped data file.
 * @param {typeof fetch} fetchFn
 * @param {string} [url]
 */
export async function loadIdMap(fetchFn, url = 'data/id-map.json') {
  const res = await fetchFn(url);
  if (!res.ok) throw new Error(`The id mapping table could not be loaded (${res.status})`);
  return createIdMap(await res.json());
}
