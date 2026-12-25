// The snap matrix covers every family of connections (#201): a family in connections.js without matrix
// rows, a connector kind that belongs to no family, or an out-of-date docs/CONNECTIONS.md fails CI.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CURATED, FAMILIES, PIVOTS, RIM_HUBS, WHEELS, connectorsFromLdraw } from '../../public/js/connections.js';
import { HINGES } from '../../public/js/hinges.js';
import { BARS } from '../../public/js/bars.js';
import { FIGURE } from '../../public/js/minifig.js';
import { MATRIX } from './snap-matrix.js';
import { DOC, aspects, connectionsDoc } from '../../tools/connections-doc.mjs';

const I = '1 0 0 0 1 0 0 0 1';

test('every family has rows in the matrix, and every row belongs to a family', () => {
  for (const f of FAMILIES) assert.ok(MATRIX.some((r) => r.family === f.name), `${f.name} has no matrix rows`);
  for (const r of MATRIX) assert.ok(FAMILIES.some((f) => f.name === r.family), `${r.id}: no family ${r.family}`);
  assert.equal(new Set(MATRIX.map((r) => r.id)).size, MATRIX.length, 'no row twice');
});

test('every connector kind of the tables and the primitives belongs to a family', () => {
  const kinds = new Set(FAMILIES.flatMap((f) => f.kinds));
  const tables = [CURATED, PIVOTS, RIM_HUBS, WHEELS, HINGES, BARS, FIGURE].flatMap((t) => Object.values(t).flat());
  const primitives = connectorsFromLdraw(['connhole.dat', 'wpin2.dat', 'wpinhole.dat', 'clip3.dat', 'clh6.dat', 'joint8ball.dat', 'connect.dat', 'axleend20.dat', 'hipstud.dat']
    .map((p) => `1 16 0 0 0 ${I} ${p}`).join('\n'));
  for (const c of [...tables, ...primitives]) assert.ok(kinds.has(c.kind), `${c.kind} belongs to no family`);
});

test('every row is tested for its aspects; docs/CONNECTIONS.md is current', () => {
  for (const r of MATRIX) assert.ok(aspects(r).length >= (r.fit === null ? 1 : 5), r.id);
  assert.equal(readFileSync(DOC, 'utf8'), connectionsDoc(), 'run node tools/connections-doc.mjs');
});
