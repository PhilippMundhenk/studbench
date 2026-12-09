// The parts and colours offered for building: common bricks and plates (stud snapping), a few
// Technic parts and hinges (connection snapping, #45) and the common LDraw colours, by name.

import { t } from './i18n.js';
import { colourWord, localise, queryWords } from './part-names.js';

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
  // Technic and hinges (#45): they connect by pins, axles and hinges (connections.js)
  { part: '3700.dat', category: 'Bricks', name: 'Technic Brick 1 x 2 with Hole' },
  { part: '3701.dat', category: 'Bricks', name: 'Technic Brick 1 x 4 with Holes' },
  { part: '3709b.dat', category: 'Plates', name: 'Technic Plate 2 x 4 with Holes' },
  { part: '3738.dat', category: 'Plates', name: 'Technic Plate 2 x 8 with Holes' },
  { part: '3673.dat', category: 'Technic', name: 'Technic Pin' },
  { part: '2780.dat', category: 'Technic', name: 'Technic Pin with Friction' },
  { part: '3704.dat', category: 'Technic', name: 'Technic Axle 2' },
  { part: '3705.dat', category: 'Technic', name: 'Technic Axle 4' },
  { part: '3706.dat', category: 'Technic', name: 'Technic Axle 6' },
  { part: '3937.dat', category: 'Hinges', name: 'Hinge 1 x 2 Base' },
  { part: '3938.dat', category: 'Hinges', name: 'Hinge 1 x 2 Top' },
]);

export const CATEGORIES = Object.freeze(['Bricks', 'Plates', 'Technic', 'Hinges']);

export const COLOURS = Object.freeze([
  { code: 4, name: 'Red', rgb: 0xC91A09 },
  { code: 1, name: 'Blue', rgb: 0x0055BF },
  { code: 14, name: 'Yellow', rgb: 0xF2CD37 },
  { code: 2, name: 'Green', rgb: 0x237841 },
  { code: 15, name: 'White', rgb: 0xFFFFFF },
  { code: 0, name: 'Black', rgb: 0x05131D },
  { code: 71, name: 'Light Bluish Grey', rgb: 0xA0A5A9 },
  { code: 72, name: 'Dark Bluish Grey', rgb: 0x6C6E68 },
  { code: 70, name: 'Reddish Brown', rgb: 0x582A12 },
  { code: 19, name: 'Tan', rgb: 0xE4CD9E },
  { code: 25, name: 'Orange', rgb: 0xFE8A18 },
  { code: 27, name: 'Lime', rgb: 0xBBE90B },
]);

/** Kids mode (#37): the starter palette, a few simple parts and bright colours. */
export const STARTER_PARTS = Object.freeze(['3005.dat', '3004.dat', '3003.dat', '3001.dat', '3024.dat', '3023.dat', '3022.dat', '3020.dat']);
export const STARTER_COLOURS = Object.freeze([4, 1, 14, 2, 15, 0]);

// names from the loaded library's index (#90), for every part, not only the built-in ones
let libraryNames = new Map();
/** Uses the library's palette entries ({ part, name }) for partName(). */
export function registerParts(entries) {
  libraryNames = new Map(entries.map((e) => [e.part, e.name]));
}

/** "Brick 2 x 4" for a known part, else the file name without .dat. */
export function partName(part) {
  return PARTS.find((p) => p.part === part)?.name ?? libraryNames.get(part) ?? part.replace(/\.dat$/, '');
}

/** "Red" (in the interface language, #98) for a known colour, else "Colour 123". */
export function colourName(code) {
  const name = COLOURS.find((c) => c.code === code)?.name;
  return name ? colourWord(name) : t('palette.colour_n', { code });
}

/** The name of a part in the interface language where the word table covers it (#98), else English. */
export const localName = (part) => localise(partName(part)).text;

// the words of a part, worked out once per entry (a library has some 20,000)
const tokenCache = new WeakMap();
function tokensOf(p) {
  let tokens = tokenCache.get(p);
  if (!tokens) {
    tokens = `${p.name} ${p.part.replace('.dat', '')} ${p.category}`.toLowerCase().replace(/(\d)\s*x\s*(\d)/g, '$1 x $2').split(/\s+/);
    tokenCache.set(p, tokens);
  }
  return tokens;
}

/**
 * The parts that match a search: every word of the query must begin a word of the part's name, number or
 * category (any order, any case), so "2x4 brick" and "brick 4" both work. A word of the interface language
 * stands for the English words it translates (#98): "Steine 2x4", "brique 2 x 4". `category` narrows the
 * result to one category; `recent` (part files, newest first) comes first when the query is empty.
 */
export function searchParts(query = '', { category = '', recent = [], parts = PARTS } = {}) {
  const words = queryWords(query);
  const found = parts.filter((p) => {
    if (category && p.category !== category) return false;
    if (!words.length) return true;
    const tokens = tokensOf(p);
    return words.every((any) => any.some((w) => tokens.some((t) => t.startsWith(w))));
  });
  if (words.length) return found;
  const rank = (p) => { const i = recent.indexOf(p.part); return i < 0 ? recent.length : i; };
  return found.map((p, i) => [p, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(([p]) => p);
}
