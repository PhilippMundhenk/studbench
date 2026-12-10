import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { BuildError, createBuilder, modelText } from '../../tools/mcp/builder.js';
import { openLibrary } from '../../tools/mcp/library.js';
import { openWorkspace } from '../../tools/mcp/workspace.js';
import { parseLdraw } from '../../public/js/ldraw-io.js';

const DEMO = resolve(import.meta.dirname, '../../tools/demo-library');
function setup(config = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'sb-build-'));
  const workspace = openWorkspace(dir);
  const builder = createBuilder({ workspace, library: openLibrary(DEMO), config: { baseplate: '32x32', baseplateColour: 71, author: 'Test', ...config } });
  return { dir, workspace, builder, file: (stem = 'House', profile = 'main') => join(dir, profile, `${stem}.mpd`) };
}

test('search_parts finds parts in every language and says the sizes', async () => {
  const { builder } = setup();
  const en = await builder.searchParts({ query: 'brick 2x4' });
  assert.equal(en.language, 'en');
  assert.deepEqual(en.parts[0], { part: '3001', name: 'Brick 2 x 4', category: 'Brick', studs: '4 x 2', height: 24 });
  const de = await builder.searchParts({ query: 'Stein 2x4' });
  assert.equal(de.language, 'de');
  assert.equal(de.parts[0].localName, 'Stein 2 x 4');
  const fr = await builder.searchParts({ query: 'brique', language: 'fr', limit: 2 });
  assert.equal(fr.parts.length, 2);
  assert.ok(fr.total > 2);
  assert.equal((await builder.searchParts({ query: 'zzzz' })).total, 0);
  assert.ok((await builder.searchParts()).total > 10, 'no query: everything');
  await assert.rejects(builder.searchParts({ query: 'x', language: 'tlh' }), /Unknown language "tlh"/);
  const empty = createBuilder({ workspace: openWorkspace(tmpdir()), library: openLibrary(join(tmpdir(), 'no-library-here')) });
  await assert.rejects(empty.searchParts({ query: 'brick' }), /library is missing/);
});

test('list_colours: the palette colours, or all of the library', async () => {
  const { builder } = setup();
  const common = (await builder.listColours()).colours;
  assert.equal(common.length, 12);
  assert.deepEqual(common[0], { code: 4, name: 'Red', rgb: '#B40000', common: true });
  assert.equal(common.find((c) => c.code === 19).rgb, '#E4CD9E', 'not in the library: the palette value');
  const all = (await builder.listColours({ all: true })).colours;
  assert.equal(all.length, 12, 'the demo library has no colour beyond the palette (16 and 24 are left out)');
});

test('new_model, open_model and list_models work on the shared folder', async () => {
  const { builder, file, workspace } = setup();
  await assert.rejects(builder.describeModel(), /No model is open/);
  assert.equal(builder.open, null);
  const made = await builder.newModel({ name: 'House' });
  assert.deepEqual(made, { name: 'House', profile: 'main', baseplate: { width: 32, depth: 32, colour: 71, none: false } });
  assert.match(readFileSync(file(), 'utf8'), /0 !STUDBENCH BASEPLATE 32 32 71/);
  await assert.rejects(builder.newModel({ name: 'House' }), /There is a model named "House" already/);
  await assert.rejects(builder.newModel({ name: '' }), /needs a name/);
  assert.equal((await builder.newModel({ name: 'Flat', baseplate: 'none' })).baseplate.none, true);
  assert.equal((await builder.newModel({ name: 'Small', baseplate: { width: 16, depth: 8 } })).baseplate.width, 16);
  assert.equal((await builder.newModel({ name: 'Kid', profile: 'p1' })).profile, 'p1');
  assert.equal(builder.profile, 'p1');
  const list = await builder.listModels({ profile: 'main' });
  assert.deepEqual(list.models.map((m) => m.name), ['Flat', 'House', 'Small']);
  assert.equal(list.open, 'Kid');
  assert.equal((await builder.listModels()).profile, 'p1');
  await assert.rejects(builder.openModel({ name: 'Nope', profile: 'main' }), /There is no model "Nope" in profile main/);
  await workspace.write('main', 'Odd', '0 Odd\n1 16 0 -24 0 1 0 0 0 1 0 0 0 1 3001.dat\n1 4 0 0 0 1 0 0 0 1 0 0 0 1 s\\sub.dat\n');
  const odd = await builder.openModel({ name: 'Odd', profile: 'main' });
  assert.equal(odd.parts, 1);
  assert.equal(odd.skipped.length, 1);
  assert.deepEqual(odd.baseplate, { width: 32, depth: 32, colour: 71, none: false }, 'no baseplate in the file: the default');
  assert.deepEqual(builder.open, { name: 'Odd', parts: 1 });
  const house = await builder.openModel({ name: 'House' });
  assert.equal(house.skipped, undefined);
  // a failed first save leaves nothing open
  const broken = setup();
  writeFileSync(join(broken.dir, 'main'), 'a file where the profile folder should be');
  await assert.rejects(broken.builder.newModel({ name: 'X' }));
  assert.equal(broken.builder.open, null);
});

test('place_part on the baseplate and on top of a part, with the snap rules', async () => {
  const { builder, file } = setup();
  await builder.newModel({ name: 'House' });
  const one = await builder.placePart({ part: '3001', colour: 'red', on_baseplate: { column: 0, row: 0 } });
  assert.deepEqual(one.placed.position, { x: -280, y: -24, z: -300 });
  assert.deepEqual(one.placed.corner, { column: 0, row: 0 });
  assert.equal(one.warning, undefined);
  const two = await builder.placePart({ part: '3003.dat', colour: 1, on_top_of: { part: 1, column: 2 } });
  assert.deepEqual(two.placed.corner, { column: 2, row: 0 });
  assert.equal(two.placed.bottom, -24);
  const turned = await builder.placePart({ part: '3001', colour: '14', rotation: 1, on_baseplate: { column: 10, row: 10 } });
  assert.equal(turned.placed.studs, '2 x 4');
  const grey = await builder.placePart({ part: '3024', colour: 'Light Bluish Gray', position: { x: 50, y: -8, z: 50 } });
  assert.equal(grey.placed.colour, 71);
  const lifted = await builder.placePart({ part: '3024', colour: 'LIGHT_BLUISH_GREY', position: { x: 150, y: -100, z: 150 } });
  assert.match(lifted.warning, /floats/);
  const ldr = readFileSync(file(), 'utf8');
  assert.equal(parseLdraw(ldr).parts.length, 5, 'every change is saved at once');
  assert.match(ldr, /0 Author: Test/);
  await assert.rejects(builder.placePart({ part: '3001', colour: 4, on_baseplate: { column: 1, row: 1 } }), /Cannot go there: it overlaps part 1\./);
  await assert.rejects(builder.placePart({ part: '3001', colour: 4, on_baseplate: { column: 30, row: 0 } }), /outside the 32 x 32 baseplate/);
  await assert.rejects(builder.placePart({ part: '3001', colour: 4, position: { x: 0, y: 0, z: 0 } }), /below the top of the baseplate/);
  await assert.rejects(builder.placePart({ part: '3001', colour: 4 }), /exactly one of/);
  await assert.rejects(builder.placePart({ part: '3001', colour: 4, on_baseplate: {}, on_top_of: { part: 1 } }), /exactly one of/);
  await assert.rejects(builder.placePart({ part: '3001', colour: 4, position: { x: 'a' } }), /position needs x, y and z/);
  await assert.rejects(builder.placePart({ part: '3001', colour: 4, on_top_of: { part: 99 } }), /There is no part 99/);
  await assert.rejects(builder.placePart({ part: '9999', colour: 4, on_baseplate: {} }), /not in the LDraw library/);
  await assert.rejects(builder.placePart({ part: '../x', colour: 4, on_baseplate: {} }), /not a part number/);
  await assert.rejects(builder.placePart({ part: '3001', colour: 'plaid', on_baseplate: {} }), /not a colour Studbench knows/);
  const forced = await builder.placePart({ part: '3001', position: { x: -280, y: -40, z: -300 }, force: true });
  assert.match(forced.warning, /placed anyway: it overlaps parts 1, 2/);
  assert.equal(forced.placed.colour, 4, 'red when no colour is given');
});

test('without a baseplate the ground is the limit', async () => {
  const { builder } = setup({ baseplate: 'none' });
  await builder.newModel({ name: 'Free' });
  await assert.rejects(builder.placePart({ part: '3001', colour: 4, position: { x: 4000, y: -24, z: 0 } }), /too far from the middle/);
});

test('move_part, turn_part and remove_part check like place_part', async () => {
  const { builder } = setup();
  await builder.newModel({ name: 'House' });
  await builder.placePart({ part: '3001', colour: 4, on_baseplate: { column: 4, row: 4 } });
  await builder.placePart({ part: '3001', colour: 1, on_baseplate: { column: 10, row: 4 } });
  const moved = await builder.movePart({ id: 1, dx: 1, dz: 2 });
  assert.deepEqual(moved.moved.corner, { column: 5, row: 6 });
  const up = await builder.movePart({ id: 1, dy: 3 });
  assert.equal(up.moved.bottom, -24);
  assert.match(up.warning, /floats/);
  const back = await builder.movePart({ id: 1, position: { x: -200, y: -24, z: -200 } });
  assert.equal(back.warning, undefined);
  await assert.rejects(builder.movePart({ id: 1, dx: 1.5 }), /whole numbers/);
  await assert.rejects(builder.movePart({ id: 9 }), /There is no part 9/);
  await assert.rejects(builder.movePart({ id: 1, dx: 4 }), /overlaps part 2/);
  const forced = await builder.movePart({ id: 1, dx: 4, force: true });
  assert.match(forced.warning, /placed anyway/);
  await builder.movePart({ id: 1, dx: -4 });
  const turned = await builder.turnPart({ id: 2 });
  assert.equal(turned.turned.rotation, 1);
  assert.equal(turned.turned.studs, '2 x 4');
  assert.equal((await builder.turnPart({ id: 2, turns: -1 })).turned.rotation, 0);
  await assert.rejects(builder.turnPart({ id: 7 }), /There is no part 7/);
  await builder.placePart({ part: '3003', colour: 14, on_top_of: { part: 2 } });
  const removed = await builder.removePart({ id: 2 });
  assert.deepEqual(removed.removed, { id: 2, part: '3001' });
  assert.equal(removed.warning, 'Now floating: part 3.');
  assert.equal((await builder.removePart({ id: 3 })).warning, undefined);
  await assert.rejects(builder.removePart({ id: 3 }), /There is no part 3/);
  await builder.placePart({ part: '3001', colour: 1, on_baseplate: { column: 0, row: 0 } });
  await builder.placePart({ part: '3001', colour: 1, on_top_of: { part: 4 } });
  await builder.placePart({ part: '3001', colour: 1, on_top_of: { part: 5 } });
  const two = await builder.removePart({ id: 4 });
  assert.equal(two.warning, 'Now floating: parts 5, 6.');
});

test('describe_model gives parts, counts, the bounding box and what floats', async () => {
  const { builder } = setup();
  await builder.newModel({ name: 'House' });
  const empty = await builder.describeModel();
  assert.equal(empty.count, 0);
  assert.equal(empty.bounds, null);
  await builder.placePart({ part: '3001', colour: 4, on_baseplate: { column: 0, row: 0 } });
  await builder.placePart({ part: '3001', colour: 4, on_top_of: { part: 1, column: 3, row: 1 } });
  await builder.placePart({ part: '3024', colour: 15, position: { x: 210, y: -72, z: 210 } });
  const d = await builder.describeModel();
  assert.equal(d.count, 3);
  assert.deepEqual(d.inventory, [{ part: '3001', colour: 4, count: 2 }, { part: '3024', colour: 15, count: 1 }]);
  assert.deepEqual(d.floating, [3]);
  assert.deepEqual(d.weak, [{ below: 1, above: 2, falls: [2] }]);
  assert.deepEqual(d.bounds.corner, { column: 0, row: 0 });
  assert.equal(d.bounds.height.bricks, 3);
  assert.equal(d.parts[0].name, 'Brick 2 x 4');
});

test('a change made elsewhere is read again, and the part numbers say so', async () => {
  const { builder, workspace, file } = setup();
  await builder.newModel({ name: 'House' });
  await builder.placePart({ part: '3001', colour: 4, on_baseplate: { column: 0, row: 0 } });
  const before = await builder.snapshot();
  assert.equal(before.parts.length, 1);
  assert.equal(before.author, 'Test');
  const text = readFileSync(file(), 'utf8');
  await workspace.write('main', 'House', text.replace(/\n$/, '\n0 // saved again by a browser\n'));
  const same = await builder.describeModel();
  assert.equal(same.note, undefined, 'the same parts: no note');
  await workspace.write('main', 'House', `${text}1 1 100 -24 100 1 0 0 0 1 0 0 0 1 3003.dat\n1 1 100 -24 100 1 0 0 0 1 0 0 0 1 9999.dat\n`);
  const changed = await builder.placePart({ part: '3024', colour: 4, on_baseplate: { column: 25, row: 25 } });
  assert.match(changed.note, /changed outside this session/);
  const d = await builder.describeModel();
  assert.equal(d.count, 4);
  assert.equal(d.parts.find((p) => p.part === '9999').note, 'not in the library');
  rmSync(file());
  await assert.rejects(builder.describeModel(), /no longer in the models folder/);
});

test('modelText writes an .mpd only when there are groups', () => {
  const p = { part: '3001.dat', colour: 4, position: { x: 0, y: -24, z: 0 }, rotation: 0 };
  assert.doesNotMatch(modelText([p], { name: 'a' }), /0 FILE/);
  assert.match(modelText([{ ...p, group: 'G' }], { name: 'a' }), /0 FILE/);
  assert.ok(new BuildError('x') instanceof Error);
});

test("somebody else's model keeps its header and licence, and says it was modified", async () => {
  const { builder, workspace, file } = setup();
  await workspace.write('main', 'Theirs', '0 Their house\n0 Name: theirs.ldr\n0 Author: Someone Else\n0 !LICENSE Licensed under CC BY 4.0 : see CAreadme.txt\n\n1 4 0 -24 0 1 0 0 0 1 0 0 0 1 3001.dat\n');
  await builder.openModel({ name: 'Theirs' });
  await builder.placePart({ part: '3003', colour: 1, on_top_of: { part: 1 } });
  const text = readFileSync(file('Theirs'), 'utf8');
  assert.match(text, /0 Author: Someone Else/);
  assert.match(text, /0 !LICENSE Licensed under CC BY 4\.0/);
  assert.match(text, /0 !HISTORY \d{4}-\d\d-\d\d \{Test\} Modified with Studbench/);
  assert.equal((await builder.snapshot()).origin.author, 'Someone Else');
  const d = await builder.describeModel();
  assert.equal(d.author, 'Someone Else');
  assert.match(d.licence, /CC BY 4\.0/);
});

test('a part turned by 45 degrees (doors #153, wheels #160) keeps its swing when the AI builds around it', async () => {
  const { builder, workspace, file } = setup();
  const swung = { part: '3001.dat', colour: 4, position: { x: 200, y: -24, z: 200 }, rotation: 0, swing: 45 };
  const plain = { part: '3001.dat', colour: 1, position: { x: -200, y: -24, z: -200 }, rotation: 0 };
  await workspace.write('main', 'Swing', modelText([swung, plain], { name: 'Swing', author: 'Test' }));
  await builder.openModel({ name: 'Swing' });
  const d = await builder.describeModel();
  assert.equal(d.parts[0].swing, 45);
  assert.equal(d.parts[1].swing, undefined);
  await builder.placePart({ part: '3003', colour: 14, on_top_of: { part: 2 } });
  await builder.movePart({ id: 1, dx: -1 });
  await builder.turnPart({ id: 1 });
  const parts = parseLdraw(readFileSync(file('Swing'), 'utf8')).parts;
  assert.equal(parts.length, 3);
  assert.equal(parts.find((p) => p.colour === 4).swing, 45, 'moved and turned, still swung');
});
