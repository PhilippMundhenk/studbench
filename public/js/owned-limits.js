// "Only what we have" (#39): remaining counts of owned parts, the palette limited to them and the
// nearest owned colour as a substitute. Pure functions, no DOM; the owned counts come from
// used-owned.js (`ownedFromRows`: Map "3001|4" -> count, LDraw part number and colour code).
import { ldrawPartNumber } from './id-map.js';
import { COLOURS } from './palette.js';

const rgbOf = (code) => COLOURS.find((c) => c.code === code)?.rgb ?? null;

/** Distance of two LDraw colours (weighted RGB, "redmean"); Infinity when one has no known RGB. */
export function colourDistance(a, b) {
  const [x, y] = [rgbOf(a), rgbOf(b)];
  if (x === null || y === null) return Infinity;
  const [r1, g1, b1] = [(x >> 16) & 255, (x >> 8) & 255, x & 255];
  const [r2, g2, b2] = [(y >> 16) & 255, (y >> 8) & 255, y & 255];
  const mean = (r1 + r2) / 2;
  const [dr, dg, db] = [r1 - r2, g1 - g2, b1 - b2];
  return Math.sqrt((2 + mean / 256) * dr * dr + 4 * dg * dg + (2 + (255 - mean) / 256) * db * db);
}

/** The candidate closest to `colour` (never the colour itself), or null; ties go to the lower code. */
export function nearestColour(colour, candidates) {
  let best = null;
  let bestDistance = Infinity;
  for (const c of [...candidates].sort((p, q) => p - q)) {
    const d = c === colour ? Infinity : colourDistance(colour, c);
    if (d < bestDistance) { best = c; bestDistance = d; }
  }
  return best;
}

/** Counts of the model's parts per "number|colour" key. */
function usedCounts(inventory) {
  const used = new Map();
  for (const e of inventory) {
    const key = `${ldrawPartNumber(e.part)}|${e.colour}`;
    used.set(key, (used.get(key) ?? 0) + e.count);
  }
  return used;
}

/** How many of a part (file name) in a colour are still free: owned minus used in the model, at least 0. */
export function leftIn(owned, inventory, file, colour) {
  const key = `${ldrawPartNumber(file)}|${colour}`;
  return Math.max(0, (owned.get(key) ?? 0) - (usedCounts(inventory).get(key) ?? 0));
}

/** The colours of a part (file name) with parts left: [{ colour, left }], most first. */
export function leftColours(owned, inventory, file) {
  const number = ldrawPartNumber(file);
  const used = usedCounts(inventory);
  const out = [];
  for (const [key, count] of owned) {
    const [part, colour] = key.split('|');
    const left = count - (used.get(key) ?? 0);
    if (part === number && left > 0) out.push({ colour: Number(colour), left });
  }
  return out.sort((a, b) => b.left - a.left || a.colour - b.colour);
}

/** The parts of a palette list that have any part left, in any colour. */
export function limitToOwned(parts, owned, inventory) {
  return parts.filter((p) => leftColours(owned, inventory, p.part).length > 0);
}

/**
 * Colour substitutes for what the model is missing: for each part and colour with too few owned, the
 * nearest colour of the same part that is still free. Returns the changes { part, file, from, to,
 * count } and what has no substitute { part, file, colour, count }.
 */
export function proposeSubstitutes(owned, inventory) {
  const used = usedCounts(inventory);
  const taken = new Map();
  const free = (part, colour) => (owned.get(`${part}|${colour}`) ?? 0) - (used.get(`${part}|${colour}`) ?? 0) - (taken.get(`${part}|${colour}`) ?? 0);
  const changes = [];
  const unresolved = [];
  const rows = [...inventory].sort((a, b) => a.part.localeCompare(b.part) || a.colour - b.colour);
  for (const e of rows) {
    const part = ldrawPartNumber(e.part);
    let missing = e.count - (owned.get(`${part}|${e.colour}`) ?? 0);
    while (missing > 0) {
      const options = leftColours(owned, inventory, e.part).map((c) => c.colour).filter((c) => free(part, c) > 0);
      const to = nearestColour(e.colour, options);
      if (to === null) { unresolved.push({ part, file: e.part, colour: e.colour, count: missing }); break; }
      const n = Math.min(missing, free(part, to));
      taken.set(`${part}|${to}`, (taken.get(`${part}|${to}`) ?? 0) + n);
      changes.push({ part, file: e.part, from: e.colour, to, count: n });
      missing -= n;
    }
  }
  return { changes, unresolved };
}
