// Export of a model's parts list as a Rebrickable CSV for Studstash's MOC import (#14).
// Pure functions, no DOM. Columns Part, Color, Quantity (Rebrickable part numbers and colour ids).

/**
 * @typedef {object} ModelPart
 * @property {string} part   part number (Rebrickable/BrickLink number; the caller maps LDraw ids)
 * @property {string|number} color  Rebrickable colour id
 * @property {number} count  how many of this part in this colour
 */

function csvField(value) {
  const s = String(value);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * Sums equal part and colour pairs and drops empty lines. Sorted by part, then colour.
 * @param {ModelPart[]} parts
 * @returns {{part: string, color: string, quantity: number}[]}
 */
export function aggregateParts(parts) {
  const sums = new Map();
  for (const p of parts ?? []) {
    const part = String(p.part ?? '').trim();
    const color = String(p.color ?? '').trim();
    const count = Math.floor(Number(p.count));
    if (!part || color === '' || !(count > 0)) continue;
    const key = `${part}\u0000${color}`;
    const row = sums.get(key) ?? { part, color, quantity: 0 };
    row.quantity += count;
    sums.set(key, row);
  }
  const collate = (a, b) => a.localeCompare(b, 'en', { numeric: true });
  return [...sums.values()].sort((a, b) => collate(a.part, b.part) || collate(a.color, b.color));
}

/**
 * The model's parts as Rebrickable CSV text.
 * @param {ModelPart[]} parts
 * @returns {string} header line and one line per part and colour, newline terminated
 */
export function mocPartsCsv(parts) {
  const lines = aggregateParts(parts).map((r) => [csvField(r.part), csvField(r.color), r.quantity].join(','));
  return ['Part,Color,Quantity', ...lines].join('\n') + '\n';
}

/** File name for the download: model name made safe, `.csv`. */
export function mocFileName(modelName) {
  const base = String(modelName ?? '').trim().replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  return `${base || 'model'}-parts.csv`;
}
