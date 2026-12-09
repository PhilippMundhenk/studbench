// Checks the interface languages (#99), like Studstash's check: every key of the English files in
// every language, no extra or duplicate keys, the same {placeholders}, the same links in _html texts,
// no key in two areas, and every key the page and the modules use exists in English.
//   node tools/check-i18n.mjs        (part of `npm run lint`)
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const dir = resolve(root, 'public/i18n');
const LANGS = ['en', 'de', 'es', 'fr', 'hi', 'zh'];
const AREAS = ['core', 'build', 'files', 'palette', 'tools'];
const problems = [];
const placeholders = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
const links = (text) => [...text.matchAll(/<a\s[^>]*href="([^"]+)"/g)].map((m) => m[1]).join(' ');
const tags = (text) => [...text.matchAll(/<\/?([a-zA-Z]+)/g)].map((m) => m[1]).filter((t) => t !== 'a');

function read(lang, area) {
  const file = resolve(dir, lang, `${area}.json`);
  let raw;
  try { raw = readFileSync(file, 'utf8'); } catch { problems.push(`${lang}/${area}.json is missing`); return {}; }
  const seen = new Set();
  for (const [, key] of raw.matchAll(/^\s*"((?:[^"\\]|\\.)+)"\s*:/gm)) {
    if (seen.has(key)) problems.push(`${lang}/${area}.json: "${key}" twice`);
    seen.add(key);
  }
  try { return JSON.parse(raw); } catch (err) { problems.push(`${lang}/${area}.json: ${err.message}`); return {}; }
}

const owner = new Map();
const english = {};
for (const area of AREAS) {
  const en = read('en', area);
  for (const key of Object.keys(en)) {
    if (owner.has(key)) problems.push(`"${key}" is in ${owner.get(key)} and ${area}`);
    owner.set(key, area);
    english[key] = en[key];
  }
  for (const lang of LANGS.slice(1)) {
    const other = read(lang, area);
    for (const key of Object.keys(en)) {
      if (!(key in other)) { problems.push(`${lang}/${area}.json: "${key}" is missing`); continue; }
      if (typeof other[key] !== 'string' || other[key].trim() === '') problems.push(`${lang}/${area}.json: "${key}" is empty`);
      else if (placeholders(other[key]) !== placeholders(en[key])) problems.push(`${lang}/${area}.json: "${key}" has {${placeholders(other[key])}}, English {${placeholders(en[key])}}`);
      else if (key.endsWith('_html') && links(other[key]) !== links(en[key])) problems.push(`${lang}/${area}.json: "${key}" has other links than English`);
      else if (!key.endsWith('_html') && /</.test(other[key])) problems.push(`${lang}/${area}.json: "${key}" has markup but is no _html key`);
      if (key.endsWith('_html') && tags(other[key]).length) problems.push(`${lang}/${area}.json: "${key}" may only hold links`);
    }
    for (const key of Object.keys(other)) if (!(key in en)) problems.push(`${lang}/${area}.json: "${key}" is not in English`);
  }
}
for (const lang of readdirSync(dir)) if (!LANGS.includes(lang) && lang !== 'parts') problems.push(`public/i18n/${lang}: unknown language`);

// the word tables of part and colour names (#98): one per language but English, the same English words,
// phrases and colours in every table, no empty translation, every colour of the palette
const { COLOURS } = await import('../public/js/palette.js');
const tables = {};
for (const lang of LANGS.slice(1)) {
  try { tables[lang] = JSON.parse(readFileSync(resolve(dir, 'parts', `${lang}.json`), 'utf8')); } catch (err) { problems.push(`parts/${lang}.json: ${err.message}`); }
}
const sections = ['words', 'phrases', 'colours'];
const keysOf = (table, section) => Object.keys(table?.[section] ?? {}).sort().join('|');
const textOf = (entry) => (typeof entry === 'string' ? entry : entry?.t);
for (const [lang, table] of Object.entries(tables)) {
  for (const section of sections) {
    if (keysOf(table, section) !== keysOf(tables.de, section)) problems.push(`parts/${lang}.json: other ${section} than parts/de.json`);
    for (const [key, entry] of Object.entries(table[section] ?? {})) {
      if (typeof textOf(entry) !== 'string' || !textOf(entry).trim()) problems.push(`parts/${lang}.json: ${section} "${key}" is empty`);
      if (section !== 'colours' && key !== key.toLowerCase()) problems.push(`parts/${lang}.json: ${section} "${key}" must be lower case`);
    }
  }
  for (const c of COLOURS) if (!(c.name in (table.colours ?? {}))) problems.push(`parts/${lang}.json: colour "${c.name}" is missing`);
}

// the keys the page and the modules use
const page = readFileSync(resolve(root, 'public/index.html'), 'utf8');
const used = [...page.matchAll(/data-i18n(?:-html)?="([^"]+)"/g)].map((m) => m[1]);
for (const [, pairs] of page.matchAll(/data-i18n-attr="([^"]+)"/g)) used.push(...pairs.split(/\s+/).map((p) => p.split(':')[1]));
const js = resolve(root, 'public/js');
for (const file of readdirSync(js).filter((f) => f.endsWith('.js'))) {
  const text = readFileSync(resolve(js, file), 'utf8');
  for (const [, key] of text.matchAll(/\bt(?:r)?\(\s*'([\w.]+)'/g)) used.push(key);
}
for (const key of new Set(used)) if (!(key in english)) problems.push(`"${key}" is used but not in the English files`);

if (problems.length) {
  console.error(`Interface texts: ${problems.length} problem(s)\n${problems.slice(0, 200).join('\n')}`);
  process.exit(1);
}
console.log(`Interface texts: ${Object.keys(english).length} keys in ${LANGS.length} languages, all complete; part words: ${Object.keys(tables.de.words).length} words, ${Object.keys(tables.de.colours).length} colours.`);
