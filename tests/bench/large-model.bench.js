// Benchmark (#41): builds a synthetic model of 5,000 parts from the fixture library and measures,
// in the page: drawing the model, one frame, draw calls, moving a part by a key, the ghost following
// the pointer, and the parts library requests when the page is opened again. Results go to
// bench-results.json and, in CI, to the job summary.
import { readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect } from '@playwright/test';
import { FIXTURE_LIBRARY } from '../helpers/zip.js';

const PARTS = 5000;

test('a 5,000-part model', async ({ page }) => {
  let all = 0;
  let requests = 0; // for the model's parts and their primitives (the palette's pictures aside)
  await page.route('**/ldraw/**', (route) => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname.replace(/^\/ldraw\//, ''));
    all += 1;
    if (/(3001|3003|3020|3023|stud)\.dat$/i.test(path)) requests += 1;
    try {
      return route.fulfill({ status: 200, contentType: 'text/plain', body: readFileSync(join(FIXTURE_LIBRARY, path)) });
    } catch {
      return route.fulfill({ status: 404, body: 'Not found' });
    }
  });
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-library', 'server', { timeout: 60000 });

  const result = await page.evaluate(async (count) => {
    const { editor, view } = window.studbench;
    const kinds = [['3001.dat', 4, 2, 24], ['3003.dat', 2, 2, 24], ['3020.dat', 4, 2, 8], ['3023.dat', 2, 1, 8]];
    const colours = [4, 1, 14, 15, 0, 2];
    // layers of parts on a 32 x 32 stud plate, each kind on a grid of 4 x 2 stud cells
    const parts = [];
    let y = 0;
    for (let layer = 0; parts.length < count; layer += 1) {
      const [part, , , h] = kinds[layer % kinds.length];
      for (let cx = 0; cx < 8 && parts.length < count; cx += 1) {
        for (let cz = 0; cz < 16 && parts.length < count; cz += 1) {
          const x = -320 + cx * 80 + 40 + (part === '3003.dat' || part === '3023.dat' ? -20 : 0);
          const z = -320 + cz * 40 + 20 + (part === '3023.dat' ? -10 : 0);
          parts.push({ part, colour: colours[(cx + cz + layer) % colours.length], position: { x, y: y - h, z } });
        }
      }
      y -= h;
    }
    const t0 = performance.now();
    for (const p of parts) editor.model.add(p);
    while (editor.objects.size < count) await new Promise((r) => setTimeout(r, 20));
    const load = performance.now() - t0;

    view.render();
    const frames = 10;
    const t1 = performance.now();
    for (let i = 0; i < frames; i += 1) {
      view.controls.rotateLeft(0.05);
      view.controls.update();
    }
    view.renderer.getContext().finish();
    const frame = (performance.now() - t1) / frames;
    const calls = view.renderer.info.render.calls;

    // moving the top part by keys: collision check against all parts, then a frame
    const top = parts.length;
    editor.select(top);
    const keys = 10;
    const t2 = performance.now();
    for (let i = 0; i < keys; i += 1) editor.handleKey({ key: i % 2 ? 'ArrowLeft' : 'ArrowRight', target: document.body });
    const move = (performance.now() - t2) / keys;
    editor.select(null);

    // the ghost follows the pointer while placing: picking and the placement check
    await editor.startPlacing();
    const area = view.renderer.domElement.parentElement;
    const rect = view.renderer.domElement.getBoundingClientRect();
    const moves = 20;
    const t3 = performance.now();
    for (let i = 0; i < moves; i += 1) {
      area.dispatchEvent(new PointerEvent('pointermove', { clientX: rect.left + rect.width * (0.3 + i / 50), clientY: rect.top + rect.height * 0.5, pointerType: 'mouse', bubbles: true }));
    }
    const ghost = (performance.now() - t3) / moves;
    editor.endGhost();

    // a tap picks a part by its shape (#174): the spatial hash's parts along the ray, their triangles
    const taps = 20;
    const t4 = performance.now();
    for (let i = 0; i < taps; i += 1) editor.pickPart(rect.left + rect.width * (0.3 + i / 50), rect.top + rect.height * (0.4 + i / 100));
    const pick = (performance.now() - t4) / taps;
    return { parts: editor.objects.size, load, frame, calls, move, ghost, pick };
  }, PARTS);

  // opening the page again: what the parts library still has to fetch
  console.log(JSON.stringify(result));
  await expect(page.locator('html')).toHaveAttribute('data-autosave', 'saved', { timeout: 120000 });
  await page.waitForTimeout(1000); // the parts cache writes in batches (300 ms)
  console.log('kept in the browser:', await page.evaluate(() => Object.keys(localStorage).map((k) => `${k}: ${localStorage.getItem(k).length}`)),
    await page.locator('#edit-status').textContent());
  requests = 0;
  all = 0;
  const t = Date.now();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-library', 'server', { timeout: 60000 });
  const libraryAt = Date.now() - t;
  const progress = setInterval(() => {
    page.evaluate(() => [window.studbench.editor.model.size, window.studbench.editor.objects.size, document.getElementById('edit-status').textContent])
      .then((s) => console.log(`reopen after ${Date.now() - t} ms (library at ${libraryAt} ms): model, drawn, status`, s), () => {});
  }, 30000);
  try {
    await page.waitForFunction((n) => window.studbench.editor.objects.size >= n, PARTS, { timeout: 12 * 60 * 1000, polling: 500 });
  } finally {
    clearInterval(progress);
  }
  result.reopen = Date.now() - t;
  result.reopenRequests = requests;
  result.reopenAll = all;

  const round = (n) => Math.round(n * 10) / 10;
  const lines = [
    `| Measure (${result.parts} parts) | Value |`, '| --- | --- |',
    `| draw the model | ${round(result.load)} ms |`,
    `| one frame | ${round(result.frame)} ms |`,
    `| draw calls per frame | ${result.calls} |`,
    `| move a part by a key | ${round(result.move)} ms |`,
    `| ghost follows the pointer | ${round(result.ghost)} ms |`,
    `| pick a part by a tap | ${round(result.pick)} ms |`,
    `| open the page again until drawn | ${result.reopen} ms |`,
    `| parts library requests then (all) | ${result.reopenAll} |`,
    `| of these for the model's parts | ${result.reopenRequests} |`,
  ];
  console.log(lines.join('\n'));
  writeFileSync('bench-results.json', JSON.stringify(result, null, 2));
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Benchmark\n\n${lines.join('\n')}\n`);
  expect(result.parts).toBe(PARTS);
  expect(result.pick, 'a tap finds its part at once, also among 5,000').toBeLessThan(50);
});
