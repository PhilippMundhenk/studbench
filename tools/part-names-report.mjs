// Translation coverage of part names (#98): the share of part descriptions whose localised name is complete
// (every word in the language's word table), per language, and the words missing most often. A report, not
// a gate; CI writes it to the job summary.
//   node tools/part-names-report.mjs [file with one description per line]   (default: tests/fixtures/part-names.txt)
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { coverage, usePartWords } from '../public/js/part-names.js';

const root = resolve(import.meta.dirname, '..');
const file = resolve(process.argv[2] ?? resolve(root, 'tests/fixtures/part-names.txt'));
const names = readFileSync(file, 'utf8').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
const lines = ['### Part names in other languages (#98)', '', `${names.length} part names from \`${file.replace(`${root}/`, '')}\`.`, '',
  '| Language | Fully translated | Words missing most often |', '| --- | --- | --- |'];
for (const lang of ['de', 'es', 'fr', 'hi', 'zh']) {
  usePartWords(JSON.parse(readFileSync(resolve(root, 'public/i18n/parts', `${lang}.json`), 'utf8')));
  const { share, missing } = coverage(names);
  lines.push(`| ${lang} | ${(share * 100).toFixed(1)} % | ${missing.slice(0, 8).map(([w, n]) => `${w} (${n})`).join(', ') || '–'} |`);
}
console.log(lines.join('\n'));
