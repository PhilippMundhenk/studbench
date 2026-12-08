// The parts and colours offered for building: common bricks and plates (the MVP's snapping
// handles these) and the common LDraw colours, by name.

export const PARTS = Object.freeze([
  { part: '3005.dat', category: 'Bricks', name: 'Brick 1 x 1' },
  { part: '3004.dat', category: 'Bricks', name: 'Brick 1 x 2' },
  { part: '3622.dat', category: 'Bricks', name: 'Brick 1 x 3' },
  { part: '3010.dat', category: 'Bricks', name: 'Brick 1 x 4' },
  { part: '3003.dat', category: 'Bricks', name: 'Brick 2 x 2' },
  { part: '3002.dat', category: 'Bricks', name: 'Brick 2 x 3' },
  { part: '3001.dat', category: 'Bricks', name: 'Brick 2 x 4' },
  { part: '3024.dat', category: 'Plates', name: 'Plate 1 x 1' },
  { part: '3023.dat', category: 'Plates', name: 'Plate 1 x 2' },
  { part: '3623.dat', category: 'Plates', name: 'Plate 1 x 3' },
  { part: '3710.dat', category: 'Plates', name: 'Plate 1 x 4' },
  { part: '3022.dat', category: 'Plates', name: 'Plate 2 x 2' },
  { part: '3021.dat', category: 'Plates', name: 'Plate 2 x 3' },
  { part: '3020.dat', category: 'Plates', name: 'Plate 2 x 4' },
  { part: '3795.dat', category: 'Plates', name: 'Plate 2 x 6' },
  { part: '3034.dat', category: 'Plates', name: 'Plate 2 x 8' },
]);

export const CATEGORIES = Object.freeze(['Bricks', 'Plates']);

export const COLOURS = Object.freeze([
  { code: 4, name: 'Red' },
  { code: 1, name: 'Blue' },
  { code: 14, name: 'Yellow' },
  { code: 2, name: 'Green' },
  { code: 15, name: 'White' },
  { code: 0, name: 'Black' },
  { code: 71, name: 'Light Bluish Grey' },
  { code: 72, name: 'Dark Bluish Grey' },
  { code: 70, name: 'Reddish Brown' },
  { code: 19, name: 'Tan' },
  { code: 25, name: 'Orange' },
  { code: 27, name: 'Lime' },
]);

/** "Brick 2 x 4" for a known part, else the file name without .dat. */
export function partName(part) {
  return PARTS.find((p) => p.part === part)?.name ?? part.replace(/\.dat$/, '');
}

/** "Red" for a known colour, else "Colour 123". */
export function colourName(code) {
  return COLOURS.find((c) => c.code === code)?.name ?? `Colour ${code}`;
}

/**
 * The parts that match a search: every word of the query must begin a word of the part's name, number or
 * category (any order, any case), so "2x4 brick" and "brick 4" both work. `category` narrows the
 * result to one category; `recent` (part files, newest first) comes first when the query is empty.
 */
export function searchParts(query = '', { category = '', recent = [], parts = PARTS } = {}) {
  const words = query.toLowerCase().replace(/(\d)\s*x\s*(\d)/g, '$1 x $2').split(/\s+/).filter(Boolean);
  const found = parts.filter((p) => {
    if (category && p.category !== category) return false;
    const tokens = `${p.name} ${p.part.replace('.dat', '')} ${p.category}`.toLowerCase().split(' ');
    return words.every((w) => tokens.some((t) => t.startsWith(w)));
  });
  if (words.length) return found;
  const rank = (p) => { const i = recent.indexOf(p.part); return i < 0 ? recent.length : i; };
  return found.map((p, i) => [p, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(([p]) => p);
}
