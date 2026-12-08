// Refreshes public/data/id-map.json (#32, #85). Not part of the app; run on demand.
//
// Colours come from Rebrickable's CSV download and LDraw's LDConfig.ldr. Download the CSV at most once a day
// (Rebrickable's Downloads page is the source for bulk data; the API must not be used for full lists):
//   curl -sSLO https://cdn.rebrickable.com/media/downloads/colors.csv.gz
//   curl -sSLO https://library.ldraw.org/library/official/LDConfig.ldr
//   node tools/update-id-map.mjs --colors colors.csv.gz --ldconfig LDConfig.ldr [--out public/data/id-map.json]
//
// Part numbers that differ between LDraw and Rebrickable (optional): only the numbers that are needed are
// looked up, given with --parts 3001,3626bp01 and/or --model my.ldr (the parts of a model). This needs the
// user's own Rebrickable API key in REBRICKABLE_API_KEY (sent in the `Authorization: key` header, never stored),
// sends at most one request per second, waits when the API answers 429, and keeps every answer in
// .cache/rebrickable-parts.json so a number is never asked twice. Behind a proxy: NODE_USE_ENV_PROXY=1.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import {
  answeredNumbers, buildColorTable, ldrawLookupUrl, lookupNumbers, parseLdConfig, parseRebrickableColors,
  partLookupUrls, partsFromApi,
} from '../public/js/id-map.js';
import { parseLdraw } from '../public/js/ldraw-io.js';

// Where names alone do not decide (checked by hand against the hex values): Rebrickable id -> LDraw code.
const OVERRIDES = { 85: 85, 112: 112, 178: 178, 1001: null };
const ROOT = resolve(import.meta.dirname, '..');
const CACHE = resolve(ROOT, '.cache/rebrickable-parts.json');
const PAUSE_MS = 1100; // about one request per second
const MAX_TRIES = 5;

const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, all) => (v.startsWith('--') ? [...a, [v.slice(2), all[i + 1]]] : a), []));
if (!args.colors || !args.ldconfig) {
  console.error('Usage: node tools/update-id-map.mjs --colors colors.csv[.gz] --ldconfig LDConfig.ldr [--parts a,b] [--model file.ldr] [--out file]');
  process.exit(2);
}
let csv = readFileSync(args.colors);
if (args.colors.endsWith('.gz')) csv = gunzipSync(csv);
const { colors, unmatched } = buildColorTable(parseRebrickableColors(csv.toString('utf8')), parseLdConfig(readFileSync(args.ldconfig, 'utf8')), OVERRIDES);

const out = args.out ?? resolve(ROOT, 'public/data/id-map.json');
const previous = existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) : {};
const parts = { ...(previous.parts ?? {}) };

// the part numbers asked for
const wanted = [...(args.parts ? args.parts.split(',') : [])];
if (args.model) wanted.push(...parseLdraw(readFileSync(args.model, 'utf8')).parts.map((p) => p.part));

const cache = existsSync(CACHE) ? JSON.parse(readFileSync(CACHE, 'utf8')) : { checked: {}, parts: {} };
const todo = lookupNumbers(wanted, new Set(Object.keys(cache.checked)));
const key = process.env.REBRICKABLE_API_KEY;
if (todo.length && !key) {
  console.error(`${todo.length} part numbers need a lookup: set REBRICKABLE_API_KEY to your own Rebrickable API key.`);
  process.exit(2);
}

let last = 0;
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
/** One API request, paced to about one per second; a 429 answer waits as long as the API asks. */
async function get(url) {
  for (let tries = 1; ; tries += 1) {
    await wait(Math.max(0, last + PAUSE_MS - Date.now()));
    last = Date.now();
    const res = await fetch(url, { headers: { Authorization: `key ${key}`, Accept: 'application/json' } });
    if (res.status === 429 && tries < MAX_TRIES) {
      const seconds = Number(res.headers.get('retry-after')) || 2 ** tries * 5;
      console.warn(`Rebrickable asks to slow down; waiting ${seconds} s.`);
      await wait(seconds * 1000);
      continue;
    }
    if (!res.ok) throw new Error(`Rebrickable API answered ${res.status} for ${url.replace(/\?.*/, '')}`);
    return res.json();
  }
}
const saveCache = () => {
  mkdirSync(dirname(CACHE), { recursive: true });
  writeFileSync(CACHE, JSON.stringify(cache) + '\n');
};

// batched by part number, then one by one by LDraw id for numbers Rebrickable does not use itself
for (const url of partLookupUrls(todo)) {
  const page = await get(url);
  Object.assign(cache.parts, partsFromApi(page.results));
  for (const n of answeredNumbers(page.results)) cache.checked[n] = true;
  saveCache();
}
for (const n of todo.filter((m) => !cache.checked[m])) {
  const page = await get(ldrawLookupUrl(n));
  Object.assign(cache.parts, partsFromApi(page.results));
  cache.checked[n] = true; // also when not found: not asked again
  saveCache();
}
for (const n of lookupNumbers(wanted)) if (cache.parts[n]) parts[n] = cache.parts[n];

const data = {
  generated: new Date().toISOString().slice(0, 10),
  sources: ['Rebrickable colors.csv (data sourced from Rebrickable)', 'LDraw LDConfig.ldr', Object.keys(parts).length ? 'Rebrickable API external_ids of the needed parts' : 'parts: same number assumed'],
  colors,
  parts,
};
writeFileSync(out, JSON.stringify(data) + '\n');
console.log(`${colors.length} colours, ${Object.keys(parts).length} differing part numbers (${todo.length} looked up); ${unmatched.length} Rebrickable colours without an LDraw colour`);
