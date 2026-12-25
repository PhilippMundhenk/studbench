// Large models (#41): parts drawn as instances per part and colour, the parts library kept in
// IndexedDB, and the spatial hash behind collisions.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, ready, LOAD, drawn, cacheWritten } from './fixtures.js';
import { FIXTURE_LIBRARY } from '../helpers/zip.js';

async function start(page, log = []) {
  await page.route('**/ldraw/**', (route) => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname.replace(/^\/ldraw\//, ''));
    log.push(`${route.request().method()} ${path}`);
    try {
      return route.fulfill({ status: 200, contentType: 'text/plain', headers: { etag: '"fixture-1"' }, body: readFileSync(join(FIXTURE_LIBRARY, path)) });
    } catch {
      return route.fulfill({ status: 404, body: 'Not found' });
    }
  });
  await ready(page);
  await expect(page.locator('html')).toHaveAttribute('data-library', 'server', LOAD);
}

const run = (page, fn, arg) => page.evaluate(fn, arg);

test('copies of a part in a colour are one instanced draw; edges and conditional lines too', async ({ page }) => {
  const shaderErrors = [];
  page.on('console', (m) => { if (m.type() === 'error' && /shader|program|webgl/i.test(m.text())) shaderErrors.push(m.text()); });
  await start(page);
  // 40 plates 1 x 2 in red (more than the first block of 16 copies) and 2 in blue
  await run(page, () => {
    const { model } = window.studbench.editor;
    for (let i = 0; i < 40; i += 1) model.add({ part: '3023.dat', colour: 4, position: { x: -300 + (i % 10) * 60, y: -8, z: -290 + Math.floor(i / 10) * 40 } });
    model.add({ part: '3023.dat', colour: 1, position: { x: 0, y: -8, z: 110 } });
    model.add({ part: '3023.dat', colour: 1, position: { x: 60, y: -8, z: 110 } });
  });
  await expect.poll(() => drawn(page), LOAD).toBe(42);
  const info = () => run(page, () => {
    const { editor, view } = window.studbench;
    view.renderer.info.reset();
    view.renderer.info.autoReset = false;
    view.render();
    view.renderer.info.autoReset = true;
    const instanced = view.model.children.filter((o) => o.name.startsWith('instances'));
    return {
      copies: editor.instancer.size,
      batches: editor.instancer.batches,
      calls: view.renderer.info.render.calls,
      kinds: instanced.map((o) => (o.isInstancedMesh ? 'faces' : o.isConditionalLine ? 'conditional' : 'edges')).sort(),
      counts: instanced.map((o) => (o.isInstancedMesh ? o.count : o.geometry.instanceCount)),
      byKey: Object.fromEntries(instanced.map((o) => [o.name.slice('instances '.length), o.isInstancedMesh ? o.count : o.geometry.instanceCount])),
    };
  });
  const before = await info();
  expect(before.copies).toBe(42);
  expect(before.batches).toBe(2);
  expect(before.calls).toBeLessThan(42); // one draw per piece of the part, not per copy
  expect(before.kinds.filter((k) => k === 'edges').length).toBe(2);
  expect(before.kinds.filter((k) => k === 'conditional').length).toBe(2);
  expect(before.counts.sort((a, b) => a - b).at(-1)).toBe(40);

  // removing a copy in the middle moves the last one into its place; a new colour moves a copy
  await run(page, () => {
    const { model } = window.studbench.editor;
    model.remove(5);
    model.update(6, { colour: 1 });
  });
  await expect.poll(async () => (await info()).byKey).toEqual({ '3023.dat 4': 38, '3023.dat 1': 3 });
  // the copy that moved is drawn where its part is
  const ok = await run(page, () => {
    const { editor } = window.studbench;
    const { THREE } = window.studbench.view;
    const faces = editor.instancer;
    const id = 40;
    const proxy = editor.objects.get(id);
    proxy.updateMatrix();
    const mesh = window.studbench.view.model.children.find((o) => o.isInstancedMesh && o.count === 38);
    const m = new THREE.Matrix4();
    for (let i = 0; i < mesh.count; i += 1) {
      mesh.getMatrixAt(i, m);
      const p = new THREE.Vector3().setFromMatrixPosition(m);
      if (Math.abs(p.x - proxy.position.x) < 0.01 && Math.abs(p.z - proxy.position.z) < 0.01) return faces.size === 41;
    }
    return false;
  });
  expect(ok).toBe(true);
  await run(page, () => window.studbench.editor.model.clear());
  expect((await info()).counts.every((n) => n === 0)).toBe(true);
  expect(shaderErrors).toEqual([]);
});

test('the parts library is kept in the browser: opening the page again fetches no parts', async ({ page }) => {
  const log = [];
  await start(page, log);
  await run(page, () => window.studbench.editor.model.add({ part: '3001.dat', colour: 4, position: { x: 0, y: -24, z: 0 } }));
  await expect.poll(() => drawn(page), LOAD).toBe(1);
  expect(log.some((l) => l === 'GET parts/3001.dat')).toBe(true);
  expect(log.some((l) => l.startsWith('HEAD LDConfig.ldr'))).toBe(true);
  // the app's signals instead of a fixed wait (#140): the palette pictures are drawn, the model is
  // kept (autosave) and every file read so far is written to the cache
  // (#208) every tile was seen by the palette's observer (data-near), and the ones near the view have
  // their pictures: a tile still `waiting` for its first report would ask for its part after the reload
  await page.waitForFunction(() => [...document.querySelectorAll('.part-tile')].every((tile) => tile.dataset.preview !== 'drawing'
    && !(tile.dataset.preview === 'waiting' && tile.dataset.near !== 'false')), null, LOAD);
  await expect(page.locator('html')).toHaveAttribute('data-autosave', 'saved', LOAD);
  await drawn(page);
  await page.evaluate(() => window.studbench.palette.previewer.flush());
  await cacheWritten(page);
  log.length = 0;
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-library', 'server', LOAD);
  await expect.poll(() => drawn(page), LOAD).toBe(1);
  expect(log.filter((l) => /^GET (parts|p)\//.test(l))).toEqual([]);
  expect(await run(page, () => window.studbench.library.source.cache.size)).toBeGreaterThan(1);

  // offline the version check gets no answer: the kept cache is used as it is
  await page.route('**/ldraw/LDConfig.ldr', (route) => (route.request().method() === 'HEAD' ? route.abort() : route.fallback()));
  log.length = 0;
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-library', 'server', LOAD);
  await expect.poll(() => drawn(page), LOAD).toBe(1);
  expect(log.filter((l) => /^GET (parts|p)\//.test(l))).toEqual([]);
});

test('collisions use the spatial hash: only parts nearby are checked', async ({ page }) => {
  await start(page);
  await run(page, () => {
    const { model } = window.studbench.editor;
    model.add({ part: '3001.dat', colour: 4, position: { x: 0, y: -24, z: 0 } });
    model.add({ part: '3001.dat', colour: 4, position: { x: 200, y: -24, z: 200 } });
  });
  await expect.poll(() => drawn(page), LOAD).toBe(2);
  const near = await run(page, () => window.studbench.editor.hash.near({ min: { x: -10, y: 0, z: -10 }, max: { x: 10, y: 0, z: 10 } }));
  expect(near).toEqual([1]);
  await run(page, () => window.studbench.editor.model.update(1, { position: { x: 200, z: 120 } }));
  expect(await run(page, () => window.studbench.editor.hash.near({ min: { x: -10, y: 0, z: -10 }, max: { x: 10, y: 0, z: 10 } }))).toEqual([]);
  // moving by keys into the other brick is still refused
  await run(page, () => window.studbench.editor.select(1));
  for (let i = 0; i < 3; i += 1) await page.keyboard.press('ArrowDown');
  await expect(page.locator('#edit-status')).toHaveText('Cannot move it: it overlaps another part.');
});

test('without IndexedDB for the cache, the library still works from memory', async ({ page }) => {
  await page.addInitScript(() => {
    const open = indexedDB.open.bind(indexedDB);
    indexedDB.open = (name, version) => {
      if (name === 'studbench-parts') throw new Error('blocked, as in some private windows');
      return open(name, version);
    };
  });
  await start(page);
  await run(page, () => window.studbench.editor.model.add({ part: '3001.dat', colour: 4, position: { x: 0, y: -24, z: 0 } }));
  await expect.poll(() => drawn(page), LOAD).toBe(1);
  const cache = await run(page, () => {
    const { cache: c } = window.studbench.library.source;
    return { stored: c.stored, size: c.size, version: c.version.length };
  });
  expect(cache).toEqual({ stored: false, size: expect.any(Number), version: 28 });
  expect(cache.size).toBeGreaterThan(1);
  await run(page, () => window.studbench.library.source.cache.flush()); // nothing to write
});
