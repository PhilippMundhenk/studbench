// Kids mode's catalogue sizes (#156): which parts a child's palette offers. Pure, tested in node.
//
// - small (the default for kids): the hand-picked list public/data/kids-parts.json, about 300 common parts;
// - medium: the small list, the parts a group lists as `medium` (the single Minifig body parts, #184) and
//   the simplest parts of every group (the shortest names, up to MEDIUM_EXTRA per group): plain bricks and
//   beams come before their special variants;
// - all: every part kids mode offers today (#98), every part of the library with config.kidsAllParts.
// Small and medium leave out tiny technical parts that do nothing alone (bushes, half pins, axle joiners)
// and moved or alias files. "Only what we have" keeps the parts the family owns (Studstash, #39/#97).
// A part picked by hand is offered although kids mode leaves its kind out otherwise (a printed torso, #184).
import { groupOf, hiddenForKids } from './part-groups.js';
import { ldrawPartNumber } from './id-map.js';

export const SIZES = Object.freeze(['small', 'medium', 'all']);
export const DEFAULT_SIZE = 'small';
export const MEDIUM_EXTRA = 48;
const KEY = 'studbench.kidsCatalogue';

/** Tiny technical parts and files that are no part of their own (moved, alias, sub-file). */
export function tiny(entry) {
  const name = String(entry.name ?? '');
  if (/^[~=_|]/.test(name) || /\bMoved to\b/i.test(name)) return true;
  return /^technic (bush|pin 1\/2|axle joiner|axle connector|axle nut|washer|spacer)\b|\bhalf pin\b/i.test(name.replace(/\s+/g, ' '));
}

/** The part files of a list of every group of kids-parts.json ({ groups: { id: { parts, medium } } }); bad data gives none. */
function listed(json, key) {
  const groups = json && typeof json === 'object' ? json.groups : null;
  if (!groups || typeof groups !== 'object') return new Set();
  return new Set(Object.values(groups).flatMap((g) => (Array.isArray(g?.[key]) ? g[key] : [])).filter((p) => typeof p === 'string' && /^[\w-]+\.dat$/.test(p)));
}
/** The part files of the small catalogue (every group's `parts`). */
export const smallParts = (json) => listed(json, 'parts');
/** The part files the medium size adds by hand (every group's `medium`, #184). */
export const mediumParts = (json) => listed(json, 'medium');

/** A part's number without its variant letter: 3023b.dat -> 3023. */
export const baseOf = (part) => String(part).replace(/\.dat$/i, '').replace(/(?<=\d)[a-z]$/i, '').toLowerCase();

/** The next bigger size, or null for "all". */
export const wider = (size) => SIZES[SIZES.indexOf(size) + 1] ?? null;

/** Whether the family owns the part in any colour (owned: Map "3001|4" -> count). */
export function ownsPart(owned, part) {
  const number = `${ldrawPartNumber(part)}|`;
  for (const [key, count] of owned) if (count > 0 && key.startsWith(number)) return true;
  return false;
}

/**
 * The entries a kids profile is offered: size 'small', 'medium' or 'all'; small: Set of part files;
 * medium: Set of the part files medium adds by hand; allParts: config.kidsAllParts; owned: null or the
 * owned counts, to keep only owned parts.
 */
export function catalogue(entries, { size = DEFAULT_SIZE, small = new Set(), medium = new Set(), allParts = false, owned = null } = {}) {
  let list = allParts && size === 'all' ? entries : entries.filter((e) => !hiddenForKids(e) || small.has(e.part));
  if (size !== 'all') {
    const plain = list.filter((e) => !tiny(e));
    // a listed file this library does not have (an older or newer library: 3023.dat for 3023b.dat) is
    // matched by its number without the variant letter
    const files = new Set(entries.map((e) => e.part));
    const bases = new Set([...small].filter((p) => !files.has(p)).map(baseOf));
    const picked = plain.filter((e) => small.has(e.part) || bases.has(baseOf(e.part)) || (size === 'medium' && medium.has(e.part)));
    if (size === 'medium') {
      const extra = new Map();
      const simplest = plain.filter((e) => !small.has(e.part) && !medium.has(e.part)).sort((a, b) => String(a.name).length - String(b.name).length);
      for (const e of simplest) {
        const group = groupOf(e);
        const n = extra.get(group) ?? 0;
        if (n < MEDIUM_EXTRA) { extra.set(group, n + 1); picked.push(e); }
      }
      const keep = new Set(picked);
      list = plain.filter((e) => keep.has(e));
    } else {
      list = picked;
    }
  }
  return owned ? list.filter((e) => ownsPart(owned, e.part)) : list;
}

/** The catalogue settings of a profile: { size, owned }; `fallback` is the size without a choice. */
export function readKidsSettings(storage, id, fallback = DEFAULT_SIZE) {
  try {
    const all = JSON.parse(storage.getItem(KEY)) ?? {};
    const mine = all[id] ?? {};
    return { size: SIZES.includes(mine.size) ? mine.size : fallback, owned: mine.owned === true };
  } catch {
    return { size: fallback, owned: false };
  }
}

/** Keeps a profile's catalogue settings; false when the browser refuses. */
export function writeKidsSettings(storage, id, settings) {
  try {
    let all = {};
    try { all = JSON.parse(storage.getItem(KEY)) ?? {}; } catch { all = {}; }
    all[id] = { size: settings.size, owned: !!settings.owned };
    storage.setItem(KEY, JSON.stringify(all));
    return true;
  } catch {
    return false;
  }
}
