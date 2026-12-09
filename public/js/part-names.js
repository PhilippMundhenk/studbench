// Part and colour names in the interface language (#98). Pure, tested in node.
//
// LDraw part descriptions are English only. public/i18n/parts/<language>.json holds a table of the common
// words of part names (brick, plate, tile, slope, round, with, hole …), a few phrases, and the colour names
// (own translations, see docs/TRANSLATIONS.md). localise() turns a description into a localised short name
// word by word: a word the table does not know stays English (never a guess) and the name counts as
// incomplete. Search maps the words of the query back to the English words of the table (loosely: case,
// accents, umlauts, plural endings), so "Steine 2x4", "brique 2 x 4" and "砖块 2x4" find "Brick 2 x 4";
// English always works too.

let table = null; // the loaded language's table, or null for English
let reverse = []; // [normalised form, English word] of the table, for search
let english = new Set(); // the English words of the table

const LATIN_FOLD = /[̀-ͯ]/g; // combining accents of Latin letters only (Devanagari's signs stay)
const CJK = /[㐀-鿿豈-﫿]/;
const CJK_RUN = /[㐀-鿿豈-﫿]+|[^㐀-鿿豈-﫿]+/g;

/** A word for comparing: lower case, without accents, ß → ss, "45°" → "45". */
export const fold = (word) => String(word).toLowerCase().normalize('NFD').replace(LATIN_FOLD, '').replace(/ß/g, 'ss').replace(/°/g, '').normalize('NFC');

/** The forms of a table entry: a text, or { t, f (feminine), pl, alt: [] }. */
function formsOf(entry) {
  if (typeof entry === 'string') return [entry];
  return [entry.t, entry.f, entry.pl, ...(entry.alt ?? [])].filter((f) => typeof f === 'string' && f);
}

/** Uses a language's table (an object as in public/i18n/parts/<lang>.json), or null for English only. */
export function usePartWords(data) {
  table = data && typeof data === 'object' ? { words: {}, phrases: {}, colours: {}, ...data } : null;
  reverse = [];
  english = new Set();
  if (!table) return;
  for (const [key, entry] of [...Object.entries(table.words), ...Object.entries(table.phrases)]) {
    for (const word of key.split(' ')) english.add(word);
    // a phrase is found by its own words (the table has them one by one), a word by each of its forms
    if (key.includes(' ')) continue;
    for (const form of formsOf(entry)) for (const part of fold(form).split(/\s+/)) if (part) reverse.push([part, key]);
  }
}

/** Loads the table of a language; English, or a table that cannot be read, means English names. */
export async function loadPartWords(code, load = (url) => fetch(url).then((r) => (r.ok ? r.json() : null))) {
  if (!code || code === 'en') { usePartWords(null); return false; }
  const data = await load(new URL(`../i18n/parts/${code}.json`, import.meta.url).href).catch(() => null);
  usePartWords(data);
  return table !== null;
}

/** The colour's name in the language, or the English one. */
export const colourWord = (english) => (table && typeof table.colours[english] === 'string' ? table.colours[english] : english);

const ANGLE = /\b(slope(?: brick)?(?: curved)?(?: inverted)?|wedge)(\s+)(\d+(?:\.\d+)?)(?![\d.]|\s*x\b)/gi;

const UNITS = /^(x|mm|cm|d|h|l|m)$/i;

/**
 * The localised short name of an LDraw description: { text, complete, missing (words not in the table) } ("Plate Round 1 x 1 with Hole" →
 * "Platte rund 1 x 1 mit Loch"). Without a table, or for an empty name, the English text, complete.
 */
export function localise(description) {
  const name = String(description ?? '').replace(/\s+/g, ' ').trim();
  if (!table || !name) return { text: name, complete: true, missing: [] };
  const words = table.words;
  const phrases = Object.keys(table.phrases).sort((a, b) => b.split(' ').length - a.split(' ').length);
  const adjectivesFirst = table.order === 'adjective-noun';
  // pieces: words (to translate) and everything between them (numbers, spaces, punctuation), kept as it is
  const source = name.replace(ANGLE, (all, word, space, angle) => `${word}${space}${angle}°`);
  const pieces = source.match(/[A-Za-z]+|[^A-Za-z]+/g);
  const out = []; // { text, noun?, adjective?, gender? }
  const missing = []; // the words the table does not know
  let gender = '';
  for (let i = 0; i < pieces.length; i += 1) {
    const piece = pieces[i];
    if (!/^[A-Za-z]/.test(piece)) { out.push({ text: piece }); continue; }
    const lower = piece.toLowerCase();
    // the longest phrase that starts here (its words separated by single spaces)
    const phrase = phrases.find((p) => {
      const parts = p.split(' ');
      return parts.every((w, n) => pieces[i + n * 2]?.toLowerCase() === w && (n === parts.length - 1 || pieces[i + n * 2 + 1] === ' '));
    });
    if (phrase) {
      out.push({ text: formsOf(table.phrases[phrase])[0] });
      i += phrase.split(' ').length * 2 - 2;
      continue;
    }
    // the "x" of sizes, units and letters stuck to a number stay as they are: 2 x 4, 11mm, 8H, D.
    if (UNITS.test(piece) || /\d$/.test(pieces[i - 1] ?? '')) { out.push({ text: piece }); continue; }
    const colour = Object.keys(table.colours).find((c) => c.toLowerCase() === lower);
    if (colour) { out.push({ text: table.colours[colour], adjective: true }); continue; }
    const entry = words[lower];
    if (entry === undefined) { missing.push(lower); out.push({ text: piece }); continue; }
    if (typeof entry === 'object' && entry.adj) {
      out.push({ text: (gender === 'f' && entry.f) || entry.t, adjective: true });
    } else if (typeof entry === 'object' && entry.post) {
      out.push({ text: entry.t, post: true });
    } else {
      if (typeof entry === 'object' && entry.g) gender = entry.g;
      out.push({ text: formsOf(entry)[0], noun: true });
    }
  }
  // Hindi and Chinese put the adjective before its noun: "Plate Round" → "गोल प्लेट"; Hindi's postpositions
  // follow their noun: "with Hole" → "छेद के साथ"
  if (adjectivesFirst) {
    for (let i = 2; i < out.length; i += 1) {
      const swap = (out[i].adjective && out[i - 2].noun) || (out[i - 2].post && out[i].noun);
      if (swap && out[i - 1].text === ' ') {
        [out[i - 2], out[i]] = [out[i], out[i - 2]];
        out[i].noun = false; // one swap per word
        out[i].post = false;
      }
    }
  }
  let text = out.map((o) => o.text).join('');
  // Chinese writes its words without spaces: "带 孔" → "带孔" (numbers keep theirs)
  if (table.spaces === false) text = text.replace(/([\u3400-\u9fff]) (?=[\u3400-\u9fff])/g, '$1');
  if (table.capitalise !== false) text = text.charAt(0).toUpperCase() + text.slice(1);
  return { text, complete: missing.length === 0, missing };
}

/** The English words a query word stands for (itself included): "Steine" → ["steine", "brick"]. */
export function englishFor(word) {
  const w = fold(word);
  const found = new Set([w]);
  // a form that begins with the word, or the word is the form with an ending (Steine, Platten, briques)
  const loose = (form) => form.startsWith(w) || (form.length >= 3 && w.startsWith(form) && w.length - form.length <= 3);
  for (const [form, key] of reverse) {
    if (!loose(form)) continue;
    found.add(key);
    if (key.length > 3 && key.endsWith('s')) found.add(key.slice(0, -1)); // "Steine" → bricks → brick
  }
  // English plurals and endings too: "bricks" → "brick"
  for (const key of english) if (key.length >= 3 && w.length > key.length && w.startsWith(key) && w.length - key.length <= 2) found.add(key);
  if (w.length > 3 && w.endsWith('s')) found.add(w.slice(0, -1));
  return [...found];
}

/** The longest forms of the table first, for cutting a Chinese query without spaces into words. */
function cjkWords(run) {
  const forms = reverse.map(([form]) => form).filter((f) => CJK.test(f)).sort((a, b) => b.length - a.length);
  const words = [];
  let rest = run;
  while (rest) {
    const form = forms.find((f) => rest.startsWith(f));
    words.push(form ?? rest.charAt(0));
    rest = rest.slice(form ? form.length : 1);
  }
  return words;
}

/**
 * The words of a query, each as the list of English words it may stand for. "2x4" becomes "2 x 4";
 * Chinese text without spaces is cut into the table's words.
 */
export function queryWords(query) {
  const spaced = String(query ?? '').replace(/(\d)\s*[x×]\s*(\d)/gi, '$1 x $2').replace(/°/g, '');
  const words = [];
  for (const raw of spaced.split(/\s+/).filter(Boolean)) {
    for (const run of raw.match(CJK_RUN)) {
      if (CJK.test(run)) words.push(...cjkWords(run));
      else words.push(run);
    }
  }
  return words.map((w) => englishFor(w));
}

/** Share of the descriptions whose names are complete in the loaded table (0 … 1), and the words missing. */
export function coverage(descriptions) {
  const missing = new Map();
  let complete = 0;
  for (const d of descriptions) {
    const result = localise(d);
    if (result.complete) complete += 1;
    for (const w of result.missing) missing.set(w, (missing.get(w) ?? 0) + 1);
  }
  return { share: descriptions.length ? complete / descriptions.length : 1, missing: [...missing].sort((a, b) => b[1] - a[1]) };
}
