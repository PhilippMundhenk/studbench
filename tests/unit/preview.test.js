// The picture queue of the palette (#154) with a stand-in for three.js and the canvas: visible first,
// dropped when not needed, one render per part tinted per colour, kept per library version, warm-up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPreviewer, hasFixedColours, luminance, tintOf, NEUTRAL } from '../../public/js/preview.js';
import { fakeIndexedDB } from '../helpers/fake-idb.js';

class V {
  set() { return this; }
  copy() { return this; }
  add() { return this; }
  normalize() { return this; }
  multiplyScalar() { return this; }
}
let shots = 0;
const THREE = {
  Scene: class { add() {} remove() {} },
  HemisphereLight: class {},
  DirectionalLight: class { position = new V(); },
  PerspectiveCamera: class { fov = 30; position = new V(); lookAt() {} },
  WebGLRenderer: class { domElement = { toDataURL: () => `data:image/png;base64,R${(shots += 1)}` }; setSize() {} render() {} },
  Group: class { rotation = {}; add() {} },
  Box3: class { setFromObject() { return { getBoundingSphere: () => ({ radius: 10, center: new V() }) }; } },
  Sphere: class {},
  Vector3: V,
};
globalThis.Image = class { decode() { return Promise.resolve(); } };
globalThis.document = { createElement: () => ({ getContext: () => ({ drawImage() {}, fillRect() {} }), toDataURL: () => 'data:image/png;base64,TINT' }) };

const hexColour = (hex) => ({ getHexString: () => hex });
const MATERIALS = {
  4: { color: hexColour('c91a09'), metalness: 0, transparent: false, emissive: { getHex: () => 0 } }, // Red
  1: { color: hexColour('0055bf'), metalness: 0, transparent: false }, // Blue
  0: { color: hexColour('1b2a34'), metalness: 0, transparent: false }, // Black: too dark to tint
  36: { color: hexColour('c91a09'), metalness: 0, transparent: true }, // Trans-Red
  383: { color: hexColour('e0e0e0'), metalness: 1, transparent: false }, // Chrome
  79: { color: hexColour('ffffff'), metalness: 0, transparent: false, emissive: { getHex: () => 0xffffff } }, // glowing
};
const mesh = (code) => ({ isMesh: true, material: { userData: { code } } });
const part = (colour, fixed = false) => ({ traverse(fn) { fn({ isMesh: false }); fn(mesh(String(colour))); if (fixed) fn(mesh('0')); fn({ isMesh: true, material: [{ userData: {} }] }); } });

/** A library stand-in: every load is logged; `gate` holds loads back until released. */
function library({ version = 'v1', fixed = [], missing = [], gate = null } = {}) {
  const loads = [];
  return {
    version,
    loads,
    loader: { getMaterial: (code) => MATERIALS[code] ?? null },
    async loadPart(name, colour) {
      loads.push(`${colour} ${name}`);
      if (gate) await gate.promise;
      if (missing.includes(name)) throw new Error(`${name} is not in the library`);
      return part(colour, fixed.includes(name));
    },
  };
}
const deferred = () => { let open; const promise = new Promise((done) => { open = done; }); return { promise, open }; };
const settle = (promises) => Promise.allSettled(promises);

test('luminance, tint colours and fixed colours', () => {
  assert.ok(Math.abs(luminance('#ffffff') - 1) < 1e-9);
  assert.ok(luminance('#b40000') > 0.03); // red is tinted
  assert.equal(luminance('#000000'), 0);
  assert.equal(tintOf(MATERIALS[4]), '#c91a09');
  assert.equal(tintOf(MATERIALS[1]), '#0055bf');
  for (const code of [0, 36, 383, 79]) assert.equal(tintOf(MATERIALS[code]), null, `colour ${code}`);
  assert.equal(tintOf(null), null);
  assert.equal(hasFixedColours(part(NEUTRAL)), false);
  assert.equal(hasFixedColours(part(NEUTRAL, true)), true);
});

test('the newest request is drawn first and a request nobody needs any more is dropped', async () => {
  const gate = deferred();
  const lib = library({ gate });
  const previewer = createPreviewer(THREE, () => lib, { idb: null });
  const controllers = [];
  const asked = [];
  for (let i = 0; i < 8; i += 1) {
    const c = new AbortController();
    controllers.push(c);
    asked.push(previewer.preview(`p${i}.dat`, 4, { signal: c.signal }));
  }
  await new Promise((done) => setTimeout(done, 10));
  assert.deepEqual(lib.loads, ['15 p0.dat', '15 p1.dat', '15 p2.dat']); // three load at once
  controllers[5].abort(); // scrolled away before its turn
  gate.open();
  const results = await settle(asked);
  assert.deepEqual(lib.loads.slice(3), ['15 p7.dat', '15 p6.dat', '15 p4.dat', '15 p3.dat']);
  assert.equal(results[5].status, 'rejected');
  assert.equal(results[5].reason.name, 'AbortError');
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 7);
  assert.equal(previewer.stats.dropped, 1);
  await new Promise((done) => setTimeout(done, 10));
  assert.equal(previewer.busy, false);
  // asked again when it comes back
  assert.equal(await previewer.preview('p5.dat', 4, { signal: new AbortController().signal }), 'data:image/png;base64,TINT');
  // an aborted signal is refused at once
  const gone = new AbortController();
  gone.abort();
  await assert.rejects(previewer.preview('p9.dat', 4, { signal: gone.signal }), { name: 'AbortError' });
});

test('one render per part: other colours are tinted, fixed colours and special colours get their own', async () => {
  const lib = library({ fixed: ['print.dat'] });
  const previewer = createPreviewer(THREE, () => lib, { idb: null });
  await previewer.preview('3001.dat', 4);
  await previewer.preview('3001.dat', 1);
  await previewer.preview('3001.dat', 1); // from memory
  assert.deepEqual(lib.loads, ['15 3001.dat']);
  assert.equal(previewer.stats.tints, 2);
  await previewer.preview('3001.dat', 0); // black: its own render
  await previewer.preview('3001.dat', 36); // transparent
  await previewer.preview('3001.dat', 9999); // a colour the library does not know
  assert.deepEqual(lib.loads.slice(1), ['0 3001.dat', '36 3001.dat', '9999 3001.dat']);
  await previewer.preview('print.dat', 4);
  await previewer.preview('print.dat', 1);
  assert.deepEqual(lib.loads.slice(4), ['15 print.dat', '4 print.dat', '1 print.dat']);
  assert.equal(previewer.stats.renders, 7);
});

test('a second visit draws nothing; a library update draws again', async () => {
  const idb = fakeIndexedDB();
  const lib = library({ fixed: ['print.dat'] });
  const first = createPreviewer(THREE, () => lib, { idb });
  for (const [name, colour] of [['3001.dat', 4], ['3001.dat', 0], ['print.dat', 4]]) await first.preview(name, colour);
  await first.flush();
  assert.equal(first.stats.renders, 4);

  const again = library();
  const second = createPreviewer(THREE, () => again, { idb });
  for (const [name, colour] of [['3001.dat', 4], ['3001.dat', 1], ['3001.dat', 0], ['print.dat', 4]]) await second.preview(name, colour);
  assert.equal(second.stats.renders, 0);
  assert.deepEqual(again.loads, []);
  assert.ok(second.stats.hits >= 3);

  const updated = library({ version: 'v2' });
  const third = createPreviewer(THREE, () => updated, { idb });
  await third.preview('3001.dat', 4);
  assert.equal(third.stats.renders, 1);
  await third.flush();
});

test('a library without a version keeps its pictures in memory only', async () => {
  const idb = fakeIndexedDB();
  const lib = library({ version: null });
  const previewer = createPreviewer(THREE, () => lib, { idb });
  await previewer.preview('3001.dat', 4);
  await previewer.flush();
  assert.equal(idb.dbs.size, 0);
});

test('a part that cannot be loaded rejects with the reason; no library rejects', async () => {
  let lib = library({ missing: ['x.dat'] });
  const previewer = createPreviewer(THREE, () => lib, { idb: null });
  await assert.rejects(previewer.preview('x.dat', 4), /not in the library/);
  await assert.rejects(previewer.preview('x.dat', 0), /not in the library/);
  lib = null;
  await assert.rejects(previewer.preview('3001.dat', 4), /No parts library/);
  previewer.warm(['3001.dat']); // nothing to warm without a library
  assert.equal(await previewer.flush(), null);
});

test('another library while parts are drawn: the old requests end, nothing of them is kept', async () => {
  const gate = deferred();
  let lib = library({ gate });
  const previewer = createPreviewer(THREE, () => lib, { idb: null });
  const asked = ['a.dat', 'b.dat', 'c.dat', 'd.dat'].map((name) => previewer.preview(name, 4));
  await new Promise((done) => setTimeout(done, 10));
  lib = library();
  previewer.reset();
  gate.open();
  const results = await settle(asked);
  assert.ok(results.every((r) => r.status === 'rejected' && r.reason.name === 'AbortError'));
  await previewer.preview('a.dat', 4);
  assert.deepEqual(lib.loads, ['15 a.dat']);
});

test('the warm-up draws only while the user is not building, and a wanted part goes first', async () => {
  let building = true;
  const lib = library();
  const previewer = createPreviewer(THREE, () => lib, { idb: null, busy: () => building });
  previewer.warm(['w1.dat', 'w2.dat', 'w3.dat']);
  await new Promise((done) => setTimeout(done, 20));
  assert.deepEqual(lib.loads, []); // paused
  assert.equal(previewer.busy, true);
  // the palette wants w3 now: it does not wait for the warm-up
  assert.match(await previewer.preview('w3.dat', 4, { signal: new AbortController().signal }), /^data:/);
  assert.deepEqual(lib.loads, ['15 w3.dat']);
  building = false;
  await new Promise((done) => setTimeout(done, 1200));
  assert.deepEqual(lib.loads, ['15 w3.dat', '15 w1.dat', '15 w2.dat']);
  assert.equal(previewer.stats.warm, 3);
  previewer.warm(['w1.dat']); // already there
  await new Promise((done) => setTimeout(done, 10));
  assert.equal(lib.loads.length, 3);
});

test('while a finger is down nothing new is loaded or drawn; it goes on when the finger is up (#233)', async () => {
  const lib = library({});
  let down = true;
  const previewer = createPreviewer(THREE, () => lib, { idb: null, paused: () => down });
  const asked = previewer.preview('a.dat', 4, { signal: new AbortController().signal });
  await new Promise((done) => setTimeout(done, 10));
  assert.deepEqual(lib.loads, []); // paused: not even started
  down = false;
  previewer.resume();
  assert.equal(await asked, 'data:image/png;base64,TINT');
  assert.deepEqual(lib.loads, ['15 a.dat']);
  // a finger comes down while a job waits for its turn: it waits for the lift
  const gate = deferred();
  const slow = library({ gate });
  const second = createPreviewer(THREE, () => slow, { idb: null, paused: () => down });
  const next = second.preview('b.dat', 4, { signal: new AbortController().signal });
  await new Promise((done) => setTimeout(done, 10));
  down = true;
  gate.open();
  await new Promise((done) => setTimeout(done, 10));
  assert.equal(second.stats.renders, 0); // loaded, not drawn while the finger is down
  down = false;
  second.resume();
  assert.equal(await next, 'data:image/png;base64,TINT');
  assert.equal(second.stats.renders, 1);
});
