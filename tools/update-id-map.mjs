// Refreshes public/data/id-map.json (#32). Not part of the app; run on demand:
//   curl -sSLO https://cdn.rebrickable.com/media/downloads/colors.csv.gz
//   curl -sSLO https://library.ldraw.org/library/official/LDConfig.ldr
//   node tools/update-id-map.mjs --colors colors.csv.gz --ldconfig LDConfig.ldr [--out public/data/id-map.json]
// With REBRICKABLE_API_KEY set (the user's own key) the part numbers that differ are read from the API too
// (external_ids; one request per 1000 parts, needs NODE_USE_ENV_PROXY=1 behind a proxy).
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { buildColorTable, parseLdConfig, parseRebrickableColors, partsFromApi } from '../public/js/id-map.js';

// Where names alone do not decide (checked by hand against the hex values): Rebrickable id -> LDraw code.
const OVERRIDES = { 85: 85, 112: 112, 178: 178, 1001: null };

const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, all) => (v.startsWith('--') ? [...a, [v.slice(2), all[i + 1]]] : a), []));
if (!args.colors || !args.ldconfig) {
  console.error('Usage: node tools/update-id-map.mjs --colors colors.csv[.gz] --ldconfig LDConfig.ldr [--out file]');
  process.exit(2);
}
let csv = readFileSync(args.colors);
if (args.colors.endsWith('.gz')) csv = gunzipSync(csv);
const { colors, unmatched } = buildColorTable(parseRebrickableColors(csv.toString('utf8')), parseLdConfig(readFileSync(args.ldconfig, 'utf8')), OVERRIDES);

let parts = {};
const key = process.env.REBRICKABLE_API_KEY;
if (key) {
  let url = 'https://rebrickable.com/api/v3/lego/parts/?inc_part_details=1&page_size=1000';
  while (url) {
    const res = await fetch(url, { headers: { Authorization: `key ${key}` } });
    if (!res.ok) throw new Error(`Rebrickable API answered ${res.status}`);
    const page = await res.json();
    Object.assign(parts, partsFromApi(page.results));
    url = page.next;
  }
}

const out = args.out ?? new URL('../public/data/id-map.json', import.meta.url).pathname;
const data = { generated: new Date().toISOString().slice(0, 10), sources: ['Rebrickable colors.csv', 'LDraw LDConfig.ldr', key ? 'Rebrickable API external_ids' : 'parts: same number assumed'], colors, parts };
writeFileSync(out, JSON.stringify(data) + '\n');
console.log(`${colors.length} colours, ${Object.keys(parts).length} differing part numbers; ${unmatched.length} Rebrickable colours without an LDraw colour`);
