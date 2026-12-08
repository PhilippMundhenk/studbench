import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  ldrawPartNumber, parseLdConfig, parseRebrickableColors, buildColorTable, partsFromApi, createIdMap,
  lookupNumbers, partLookupUrls, ldrawLookupUrl, answeredNumbers, LOOKUP_BATCH,
  describeUnknown, mapLdrawToRebrickable, mapRebrickableToLdraw, loadIdMap,
} from '../../public/js/id-map.js';

const LDCONFIG = [
  '0 LDraw.org Configuration File', '0 !COLOUR Black CODE 0 VALUE #000000 EDGE #111111',
  '0 !COLOUR Light_Bluish_Grey CODE 71 VALUE #969696 EDGE #333333', '0 !COLOUR Trans_Light_Blue CODE 43 VALUE #1 EDGE #2',
  '0 !COLOUR Medium_Lilac CODE 85 VALUE #1 EDGE #2', '0 // comment', '',
].join('\r\n');
const RB_CSV = 'id,name,rgb\n-1,[Unknown],0033B2\n0,Black,05\n71,Light Bluish Gray,A0\n41,"Trans-Light Blue",x\n85,Dark Purple,3F\n9999,[No Color],x\n7777,"Odd ""Name""",y\n';

test('part numbers are normalised from LDraw file names', () => {
  assert.equal(ldrawPartNumber('S\\3001S01.DAT'), '3001s01');
  assert.equal(ldrawPartNumber(' 3001.dat '), '3001');
  assert.equal(ldrawPartNumber(undefined), '');
});

test('LDConfig and colors.csv are parsed', () => {
  assert.deepEqual(parseLdConfig(LDCONFIG).map((c) => [c.code, c.name]), [[0, 'Black'], [71, 'Light Bluish Grey'], [43, 'Trans Light Blue'], [85, 'Medium Lilac']]);
  const rb = parseRebrickableColors(RB_CSV);
  assert.deepEqual(rb.map((c) => c.id), [0, 71, 41, 85, 7777]);
  assert.equal(rb[4].name, 'Odd "Name"');
  assert.throws(() => parseRebrickableColors('a,b\n1,2'), /colors\.csv/);
  assert.throws(() => parseRebrickableColors(''), /colors\.csv/);
  assert.throws(() => parseRebrickableColors('id,name\nx,y'), /Cannot read/);
});

test('colour table joins by name, overrides win, the rest is reported', () => {
  const { colors, unmatched } = buildColorTable(parseRebrickableColors(RB_CSV), parseLdConfig(LDCONFIG), { 85: 85, 0: null });
  assert.deepEqual(colors, [[43, 41, 'Trans-Light Blue'], [71, 71, 'Light Bluish Gray'], [85, 85, 'Dark Purple']]);
  assert.deepEqual(unmatched, ['0 Black', '7777 Odd "Name"']);
});

test('Rebrickable API parts: only differing numbers, first one wins', () => {
  assert.deepEqual(partsFromApi([
    { part_num: '3001', external_ids: { LDraw: ['3001'] } },
    { part_num: '970c00', external_ids: { LDraw: ['970C00P1', '970c00'] } },
    { part_num: 'x1', external_ids: { LDraw: ['P.DAT'] } }, { part_num: 'x2', external_ids: { LDraw: ['p'] } },
    { part_num: 'none', external_ids: {} }, { part_num: 'bare' },
  ]), { '970c00p1': '970c00', p: 'x1' });
  assert.deepEqual(partsFromApi(undefined), {});
});

const map = createIdMap({ colors: [[43, 41, 'Trans-Light Blue'], [4, 4, 'Red'], [9, 4, 'Dup']], parts: { 3626: '3626c' } });

test('colour lookups both ways, unknown gives null', () => {
  assert.equal(map.rebrickableColor('43'), 41);
  assert.equal(map.ldrawColor(41), 43);
  assert.equal(map.ldrawColor('4'), 4);
  assert.equal(map.rebrickableColor(9), 4);
  assert.equal(map.colorName('41'), 'Trans-Light Blue');
  assert.equal(map.rebrickableColor(999), null);
  assert.equal(map.rebrickableColor('red'), null);
  assert.equal(map.ldrawColor(undefined), null);
  assert.equal(map.colorCount, 3);
});

test('part lookups both ways, equal numbers pass through', () => {
  assert.equal(map.rebrickablePart('3626.dat'), '3626c');
  assert.equal(map.rebrickablePart('3001'), '3001');
  assert.equal(map.rebrickablePart(''), null);
  assert.equal(map.ldrawPart('3626C'), '3626');
  assert.equal(map.ldrawPart('3001'), '3001');
  assert.equal(map.ldrawPart(' '), null);
  assert.equal(createIdMap(undefined).rebrickablePart('1'), '1');
});

test('model parts to Rebrickable: unknown colours are listed in plain words', () => {
  const r = mapLdrawToRebrickable(map, [
    { part: '3626.dat', color: 43, count: 2 }, { part: '3001', color: 16, count: 1 }, { part: '3001', color: 24, count: 3 },
    { part: '3001', color: 9999, count: 1 }, { part: '', color: 4, count: 1 },
  ]);
  assert.deepEqual(r.parts, [{ part: '3626c', color: 41, count: 2 }]);
  assert.deepEqual(r.unknown.map((u) => u.reason), ['main-colour', 'main-colour', 'ldraw-colour', 'part']);
  assert.match(r.messages[0], /Part 3001: 1 piece still use LDraw colour 16, which means the colour of the part/);
  assert.match(r.messages[1], /3 pieces .* edge colour/);
  assert.match(r.messages[2], /LDraw colour 9999, which has no Rebrickable colour/);
  assert.match(r.messages[3], /without a part number/);
  assert.deepEqual(mapLdrawToRebrickable(map, undefined).parts, []);
});

test('owned rows to LDraw: unknown and empty colours are listed', () => {
  const r = mapRebrickableToLdraw(map, [
    { part: '3626c', color: '41', quantity: 5 }, { part: '3001', color: '', quantity: 1 }, { part: '3001', color: '777', quantity: 2 }, { part: '', color: '4', quantity: 1 },
  ]);
  assert.deepEqual(r.rows, [{ part: '3626', color: 43, quantity: 5 }]);
  assert.equal(r.unknown.length, 3);
  assert.match(r.messages[0], /Part 3001: 1 piece in Rebrickable colour "", which has no LDraw colour/);
  assert.match(describeUnknown(r.unknown[1]), /2 pieces in Rebrickable colour "777"/);
  assert.deepEqual(mapRebrickableToLdraw(map, undefined).rows, []);
});

test('loader reads the table or says why not', async () => {
  const ok = await loadIdMap(async () => ({ ok: true, json: async () => ({ colors: [[1, 1, 'Blue']] }) }));
  assert.equal(ok.rebrickableColor(1), 1);
  await assert.rejects(loadIdMap(async () => ({ ok: false, status: 404 })), /could not be loaded \(404\)/);
});

test('the shipped table covers the common colours in both directions', () => {
  const shipped = createIdMap(JSON.parse(readFileSync(new URL('../../public/data/id-map.json', import.meta.url), 'utf8')));
  for (const [ld, rb] of [[0, 0], [4, 4], [15, 15], [71, 71], [72, 72], [320, 320], [43, 41]]) {
    assert.equal(shipped.rebrickableColor(ld), rb, `LDraw ${ld}`);
    assert.equal(shipped.ldrawColor(rb), ld, `Rebrickable ${rb}`);
  }
});

test('round trip through the export and the owned-parts reader', async () => {
  const { mocPartsCsv } = await import('../../public/js/moc-export.js');
  const { parseOwnedParts } = await import('../../public/js/owned-parts.js');
  const used = [{ part: '3626.dat', color: 43, count: 2 }, { part: '3001', color: 4, count: 3 }];
  const csv = mocPartsCsv(mapLdrawToRebrickable(map, used).parts);
  const back = mapRebrickableToLdraw(map, parseOwnedParts(csv));
  assert.deepEqual(back.rows.map((r) => [r.part, r.color, r.quantity]), [['3001', 4, 3], ['3626', 43, 2]]);
  assert.deepEqual(back.unknown, []);
});

test('Rebrickable lookups are targeted: only the needed numbers, batched with part_nums, never the whole list (#85)', () => {
  assert.deepEqual(lookupNumbers(['3001.dat', 'parts/3001.DAT', '3003', '', '3626bp01.dat'], new Set(['3003'])), ['3001', '3626bp01']);
  assert.deepEqual(lookupNumbers([]), []);
  const many = Array.from({ length: LOOKUP_BATCH + 1 }, (_, i) => `p${i}`);
  const urls = partLookupUrls(many);
  assert.equal(urls.length, 2);
  assert.match(urls[0], /^https:\/\/rebrickable\.com\/api\/v3\/lego\/parts\/\?part_nums=p0,p1,/);
  assert.match(urls[0], /&inc_part_details=1&inc_color_details=0&page_size=50$/);
  assert.match(urls[1], /part_nums=p50&/);
  assert.ok(urls.every((u) => !/page=\d/.test(u.replace('page_size', ''))));
  assert.deepEqual(partLookupUrls([]), []);
  assert.equal(ldrawLookupUrl('a b', 'https://x/'), 'https://x/?ldraw_id=a%20b&inc_part_details=1&inc_color_details=0');
  assert.deepEqual([...answeredNumbers([{ part_num: '970C00', external_ids: { LDraw: ['970c00p1.dat'] } }, {}])], ['970c00', '970c00p1']);
  assert.deepEqual([...answeredNumbers(undefined)], []);
});
