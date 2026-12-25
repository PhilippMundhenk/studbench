// The picture categories of the kids palette (#98, #109) and the category filter of the grown-ups' palette.
// Pure, tested in node.
//
// Every part goes to one group by its LDraw category (the !CATEGORY line, else the first word of its
// description), a few by a word of their name; what fits nowhere goes to "More", so the groups hold every
// part the palette offers. Inside a group the common, simple parts come first (FAVOURITES), then the rest
// by name. Large groups are split into sub-groups a child recognises (#156): bricks, plates and tiles by 1 × n,
// 2 × n and round, Technic into beams, pins and axles, gears, connectors and panels, and so on (GROUP_SUBGROUPS).
// Kids mode leaves out by default what is odd for a child: stickers, printed (patterned) variants, very
// large plates and baseplates, and parts of other systems (Duplo, Quatro, Primo, Scala …).

import { STARTER_PARTS } from './palette.js';

/** The groups in the order they are shown: id, emoji (shown when no picture of the part can be drawn), picture part. */
export const GROUPS = Object.freeze([
  { id: 'favourites', icon: '⭐', picture: '3001.dat' },
  { id: 'bricks', icon: '🧱', picture: '3001.dat', categories: ['brick', 'bricks'] },
  { id: 'plates', icon: '🟫', picture: '3020.dat', categories: ['plate', 'plates', 'baseplate'] },
  { id: 'tiles', icon: '⬜', picture: '3069b.dat', categories: ['tile', 'tiles'] },
  { id: 'slopes', icon: '📐', picture: '3039.dat', categories: ['slope', 'slopes', 'wedge'] },
  { id: 'round', icon: '🔵', picture: '3062b.dat', categories: ['cylinder', 'cone', 'dish', 'sphere', 'round'] },
  { id: 'wheels', icon: '🚗', picture: '4624.dat', categories: ['wheel', 'wheels', 'tyre', 'tire', 'car', 'vehicle', 'mudguard', 'tractor', 'trailer', 'train', 'plane', 'boat', 'wing', 'propellor', 'propeller', 'windscreen', 'cockpit', 'exhaust', 'forklift', 'tipper', 'crane', 'monorail'] },
  { id: 'windows', icon: '🚪', picture: '60592.dat', categories: ['window', 'windows', 'door', 'doors', 'glass', 'fence', 'ladder', 'staircase', 'garage'] },
  { id: 'figures', icon: '🙂', picture: '3626c.dat', categories: ['minifig', 'minifig accessory', 'minifig footwear', 'minifig headwear', 'minifig hipwear', 'minifig neckwear', 'figure', 'figure accessory'] },
  { id: 'nature', icon: '🌳', picture: '3741.dat', categories: ['plant', 'animal', 'rock', 'flag'] },
  { id: 'technic', icon: '⚙️', picture: '3700.dat', categories: ['technic', 'electric', 'znap', 'hose', 'screw', 'winch', 'magnet', 'conveyor'] },
  { id: 'shapes', icon: '🌉', picture: '3659.dat', categories: ['arch', 'bracket', 'hinge', 'hinges', 'bar', 'antenna', 'support', 'container', 'turntable', 'lever', 'tap', 'platform', 'tail', 'panel', 'rack', 'roadsign', 'sheet', 'grab'] },
  { id: 'more', icon: '🎁', picture: '4073.dat' },
]);

/** Sub-groups of the large groups; a part goes to the first that matches its name. */
const DIMENSIONS = /\b(\d+(?:\.\d+)?) x (\d+(?:\.\d+)?)/;
const has = (re) => (name) => re.test(name);
const rest = () => true;
export const SUBGROUPS = Object.freeze([
  { id: 'round', icon: '⚪', test: has(/\bround\b/i) },
  { id: '1xn', icon: '1×', test: has(/^\S+ 1 x \d+(?: x \d+)?$/i) },
  { id: '2xn', icon: '2×', test: has(/^\S+ 2 x \d+(?: x \d+)?$/i) },
  { id: 'special', icon: '✨', test: rest },
]);
/**
 * The sub-groups of every big group (#156), by what a child recognises. The test sees the part's name
 * and LDraw category; the last sub-group takes the rest.
 */
export const GROUP_SUBGROUPS = Object.freeze({
  bricks: SUBGROUPS,
  plates: SUBGROUPS,
  tiles: SUBGROUPS,
  slopes: [
    { id: 'curved', icon: '🌙', test: has(/\bcurved\b/i) },
    { id: 'inverted', icon: '🔻', test: has(/\binverted\b/i) },
    { id: 'straight', icon: '📐', test: has(/^slope brick \d+ [\d. x]+$/i) },
    { id: 'special', icon: '✨', test: rest },
  ],
  technic: [
    { id: 'gears', icon: '⚙️', test: has(/\b(gear|worm|differential|turntable|rack)\b/i) },
    { id: 'panels', icon: '🛡️', test: has(/\b(panel|fairing)\b/i) },
    { id: 'connectors', icon: '🔗', test: has(/\b(connector|cross block|joiner|hub|bush)\b/i) },
    { id: 'pins', icon: '📌', test: has(/\b(pin|axle)\b/i) },
    { id: 'beams', icon: '📏', test: has(/\b(beam|liftarm|technic brick|technic plate)\b/i) },
    { id: 'special', icon: '✨', test: rest },
  ],
  wheels: [
    { id: 'tyres', icon: '🛞', test: has(/\b(wheel|tyre|tire|rim)\b(?! holder| arch)/i) },
    { id: 'holders', icon: '🔩', test: has(/\b(holder|wheel arch|mudguard|axle|hitch|bogie|wheels? pins?)\b/i) },
    { id: 'vehicle', icon: '🚗', test: rest },
  ],
  windows: [
    { id: 'panes', icon: '🔲', test: has(/\b(glass|pane|shutter)\b/i) },
    { id: 'doors', icon: '🚪', test: has(/\b(door|gate|garage)\b/i) },
    { id: 'frames', icon: '🪟', test: has(/\bwindow\b/i) },
    { id: 'special', icon: '✨', test: rest },
  ],
  figures: [
    // assembled hips and legs, torsos with arms and hands (LDraw shortcuts): a figure in three taps (#184)
    { id: 'assembled', icon: '🧍', test: has(/^minifig (hips and legs|torso with (\w+ )?(dual mould )?arms and)\b/i) },
    { id: 'hats', icon: '🎩', test: (name, category) => /headwear/.test(category) || /\b(hair|hat|helmet|cap|crown|hood|headdress)\b/i.test(name) },
    { id: 'heads', icon: '🙂', test: has(/\bhead\b/i) },
    { id: 'legs', icon: '👖', test: has(/\b(legs?|hips)\b/i) },
    { id: 'bodies', icon: '👕', test: (name, category) => /neckwear/.test(category) || /\b(torso|arms?|hand|body|cape|vest)\b/i.test(name) },
    { id: 'tools', icon: '🔧', test: rest },
  ],
  nature: [
    { id: 'plants', icon: '🌿', test: (name, category) => category === 'plant' || /\b(plant|flower|leaves|tree|bush)\b/i.test(name) },
    { id: 'animals', icon: '🐾', test: (name, category) => category === 'animal' || /\banimal\b/i.test(name) },
    { id: 'special', icon: '✨', test: rest },
  ],
  shapes: [
    { id: 'arches', icon: '🌉', test: has(/\barch\b/i) },
    { id: 'hinges', icon: '🚪', test: has(/\bhinge\b/i) },
    { id: 'brackets', icon: '📐', test: has(/\bbracket\b/i) },
    { id: 'bars', icon: '🥢', test: has(/\b(bar|antenna|lamppost)\b/i) },
    { id: 'special', icon: '✨', test: rest },
  ],
  round: [
    { id: 'cones', icon: '🍦', test: has(/\bcone\b/i) },
    { id: 'dishes', icon: '🥣', test: has(/\b(dish|dome|hemisphere)\b/i) },
    { id: 'special', icon: '✨', test: rest },
  ],
});
export const SPLIT_FROM = 24; // a group with more parts than this shows its sub-groups first
export const MAX_TILES = 24; // a sub-group shows this many parts, the rest behind a "more" tile

/** Common, simple parts first, in this order (LDraw numbers): the starter set, then per kind. */
export const FAVOURITES = Object.freeze([...new Set([
  ...STARTER_PARTS,
  '3005.dat', '3004.dat', '3622.dat', '3010.dat', '3009.dat', '3008.dat', '3003.dat', '3002.dat', '3001.dat', '2456.dat', '3006.dat', '3007.dat',
  '3024.dat', '3023.dat', '3623.dat', '3710.dat', '3666.dat', '3460.dat', '3022.dat', '3021.dat', '3020.dat', '3795.dat', '3034.dat', '3832.dat', '3031.dat', '3032.dat', '3035.dat', '3030.dat', '3958.dat',
  '3070b.dat', '3069b.dat', '63864.dat', '2431.dat', '3068b.dat', '87079.dat', '6636.dat',
  '54200.dat', '3040b.dat', '3039.dat', '3665.dat', '3660.dat', '3298.dat', '4286.dat', '3037.dat', '3038.dat',
  '3062b.dat', '4073.dat', '6143.dat', '3941.dat', '4589.dat', '98138.dat',
  '4624.dat', '3641.dat', '6014.dat', '55981.dat',
  '60592.dat', '60594.dat', '60593.dat', '60596.dat', '60623.dat', '60616.dat',
  '73200b-f1.dat', '76382p00.dat', '3626c.dat', '973.dat', '970.dat', '3624.dat', '3833.dat',
  '3700.dat', '3701.dat', '3702.dat', '3673.dat', '2780.dat', '3704.dat', '3705.dat', '3706.dat', '3713.dat',
  '3937.dat', '3938.dat', '3659.dat', '3455.dat',
])]);
const favouriteRank = new Map(FAVOURITES.map((p, i) => [p, i]));

/** The group of a palette entry { part, name, category }. */
export function groupOf(entry) {
  const category = String(entry.category ?? '').toLowerCase().trim();
  const first = String(entry.name ?? '').split(' ')[0].toLowerCase();
  for (const key of [category, first]) {
    const group = GROUPS.find((g) => g.categories?.includes(key));
    if (group) return group.id;
  }
  if (/^minifig\b/.test(category)) return 'figures';
  return 'more';
}

/** The sub-group of a part of a large group (bricks, plates and tiles without a group given). */
export function subgroupOf(entry, group = 'bricks') {
  const name = String(entry.name).replace(/\s+/g, ' ').trim();
  const category = String(entry.category ?? '').toLowerCase().trim();
  return (GROUP_SUBGROUPS[group] ?? SUBGROUPS).find((s) => s.test(name, category)).id;
}

/** Whether kids mode leaves a part out (unless config.kidsAllParts): stickers, prints, huge plates, other systems. */
export function hiddenForKids(entry) {
  const name = String(entry.name ?? '');
  const category = String(entry.category ?? '').toLowerCase();
  if (/sticker|baseplate|duplo|quatro|primo|scala|belville|clikits|fabuland|znap/.test(category)) return true;
  if (/\b(sticker|pattern|patterned|obsolete|duplo|quatro|primo|scala|belville|clikits|fabuland)\b/i.test(name)) return true;
  if (/^\d+[a-z]?p[\da-z]+\.dat$/i.test(entry.part)) return true; // printed variants: 3001p01.dat, 973p1a.dat
  const size = DIMENSIONS.exec(name);
  if (size && /^(plate|baseplate|tile)\b/i.test(name) && Math.max(Number(size[1]), Number(size[2])) >= 16) return true;
  return false;
}

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
/** Favourites first (in their order), then by name. */
export function favouritesFirst(entries) {
  const rank = (e) => favouriteRank.get(e.part) ?? Infinity;
  return [...entries].sort((a, b) => rank(a) - rank(b) || collator.compare(a.name, b.name));
}

/**
 * The groups of a list of entries: [{ id, icon, picture, parts, subgroups }], only the groups with parts,
 * in GROUPS order. Favourites hold the favourite parts that are in the list. `subgroups` is null, or the
 * non-empty sub-groups [{ id, icon, parts }] of a large group.
 */
export function groupParts(entries) {
  const byGroup = new Map(GROUPS.map((g) => [g.id, []]));
  for (const e of entries) byGroup.get(groupOf(e)).push(e);
  byGroup.set('favourites', entries.filter((e) => STARTER_PARTS.includes(e.part)));
  const out = [];
  for (const g of GROUPS) {
    const parts = g.id === 'favourites'
      ? STARTER_PARTS.map((p) => byGroup.get('favourites').find((e) => e.part === p)).filter(Boolean)
      : favouritesFirst(byGroup.get(g.id));
    if (!parts.length) continue;
    let subgroups = null;
    const rules = GROUP_SUBGROUPS[g.id];
    if (rules && parts.length > SPLIT_FROM) {
      const of = new Map(parts.map((e) => [e, subgroupOf(e, g.id)]));
      const subs = rules.map((s) => ({ id: s.id, icon: s.icon, parts: parts.filter((e) => of.get(e) === s.id) })).filter((s) => s.parts.length);
      if (subs.length > 1) subgroups = subs;
    }
    out.push({ id: g.id, icon: g.icon, picture: parts.some((e) => e.part === g.picture) ? g.picture : parts[0].part, parts, subgroups });
  }
  return out;
}
