// Benchmark (#146): a large official-set-like model opened by a link (`?open=`). A generated .mpd of
// 3,000 parts in 30 submodels and 150 steps (a stand-in, not an LDraw.org file) is opened from the page's
// own address and measured in the page: fetching and opening until every part is drawn (the instancing
// of #41 draws it), one frame, draw calls, the step view (opening it, one step further) and starting
// "build it yourself". Results go to the job summary.
import { readFileSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect } from '@playwright/test';
import { FIXTURE_LIBRARY } from '../helpers/zip.js';

const PARTS = 3000;
const SUBMODELS = 30;
const STEPS_PER_SUBMODEL = 5;

/** The generated set: a main file that places SUBMODELS submodels, each built in STEPS_PER_SUBMODEL steps. */
function bigSet() {
  const kinds = ['3001.dat', '3003.dat', '3020.dat', '3023.dat'];
  const colours = [4, 1, 14, 15, 0, 2];
  const per = PARTS / SUBMODELS;
  const main = ['0 FILE set.mpd', '0 Benchmark Set', '0 Name: set.mpd', '0 Author: Studbench benchmark', '0 !LICENSE Licensed under CC BY 4.0 : see CAreadme.txt',
    '0 !STUDBENCH FIXTURE generated stand-in for a large official set, not an LDraw.org file', ''];
  const subs = [];
  for (let s = 0; s < SUBMODELS; s += 1) {
    const name = `section-${s}.ldr`;
    // the sections side by side on a 6 x 5 grid, 120 LDU apart
    main.push(`1 16 ${(s % 6) * 120 - 300} 0 ${Math.floor(s / 6) * 120 - 240} 1 0 0 0 1 0 0 0 1 ${name}`, '0 STEP');
    const lines = [`0 FILE ${name}`, `0 Section ${s}`, `0 Name: ${name}`, '0 Author: Studbench benchmark', '0 !STUDBENCH FIXTURE', ''];
    let y = 0;
    for (let i = 0; i < per; i += 1) {
      const part = kinds[i % kinds.length];
      if (i % 4 === 0) y -= 24;
      lines.push(`1 ${colours[(i + s) % colours.length]} ${(i % 2) * 40 - 20} ${y} ${(i % 4 < 2 ? 0 : 40) - 20} 1 0 0 0 1 0 0 0 1 ${part}`);
      if ((i + 1) % (per / STEPS_PER_SUBMODEL) === 0 && i + 1 < per) lines.push('0 STEP');
    }
    lines.push('0 NOFILE');
    subs.push(...lines);
  }
  main.push('0 NOFILE');
  return [...main, ...subs, ''].join('\n');
}

test('a large set opened by a link', async ({ page }) => {
  const text = bigSet();
  await page.route('**/ldraw/**', (route) => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname.replace(/^\/ldraw\//, ''));
    try {
      return route.fulfill({ status: 200, contentType: 'text/plain', body: readFileSync(join(FIXTURE_LIBRARY, path)) });
    } catch {
      return route.fulfill({ status: 404, body: 'Not found' });
    }
  });
  await page.route('**/bench/set.mpd', (route) => route.fulfill({ status: 200, contentType: 'text/plain', body: text }));
  const t0 = Date.now();
  await page.goto(`/?open=${encodeURIComponent('/bench/set.mpd')}`);
  await expect(page.locator('html')).toHaveAttribute('data-opened', 'opened', { timeout: 10 * 60 * 1000 });
  await page.waitForFunction((n) => window.studbench.editor.objects.size >= n, PARTS, { timeout: 10 * 60 * 1000, polling: 200 });
  const open = Date.now() - t0;

  const result = await page.evaluate(async () => {
    const { editor, view, build } = window.studbench;
    await editor.drawn();
    // the page keeps working after the parts are drawn (pictures, caches, autosave): until it is idle, so
    // the measures below are not slowed by it, and that time is a measure of its own
    const idle = async () => {
      const t = performance.now();
      for (let quiet = 0; quiet < 5;) {
        const deadline = await new Promise((r) => requestIdleCallback(r, { timeout: 2000 }));
        quiet = deadline.didTimeout || deadline.timeRemaining() < 30 ? 0 : quiet + 1;
      }
      return performance.now() - t;
    };
    const settle = await idle();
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
    const steps = new Set(editor.model.parts.map((p) => p.step)).size;
    const groups = editor.model.groups.length;

    const parts = editor.objects.size;
    // opening the step view, split: the click's own work, waiting for the loads (drawn()), the first label
    const t2 = performance.now();
    document.getElementById('steps-open').click();
    const click = performance.now() - t2;
    await editor.drawn();
    const loads = performance.now() - t2;
    while (!document.getElementById('step-label').textContent) await new Promise((r) => setTimeout(r, 10));
    const stepView = performance.now() - t2;
    const t3 = performance.now();
    document.getElementById('step-next').click();
    const nextStep = performance.now() - t3;
    document.getElementById('steps-close').click();
    await idle();

    const t4 = performance.now();
    await build.start();
    const buildCleared = performance.now() - t4;
    while (build.ghosts === 0) await new Promise((r) => setTimeout(r, 10));
    const buildStart = performance.now() - t4;
    return { parts, settle, frame, calls, steps, groups, click, loads, stepView, nextStep, buildCleared, buildStart };
  });
  result.open = open;
  const round = (n) => Math.round(n * 10) / 10;
  const lines = [
    `| Measure (set of ${PARTS} parts, ${result.groups} submodels, ${result.steps} steps) | Value |`, '| --- | --- |',
    `| open by link until drawn | ${result.open} ms |`,
    `| busy after drawing until idle | ${round(result.settle)} ms |`,
    `| one frame | ${round(result.frame)} ms |`,
    `| draw calls per frame | ${result.calls} |`,
    `| open the step view | ${round(result.stepView)} ms |`,
    `| of these: the click itself, until the loads settled | ${round(result.click)} ms, ${round(result.loads)} ms |`,
    `| one step further | ${round(result.nextStep)} ms |`,
    `| start "build it yourself" until the ghosts show | ${round(result.buildStart)} ms |`,
    `| of these: putting the model aside and emptying the view | ${round(result.buildCleared)} ms |`,
  ];
  console.log(lines.join('\n'));
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Benchmark: a large set by link (#146)\n\n${lines.join('\n')}\n`);
  expect(result.parts).toBe(PARTS);
  expect(result.groups).toBe(SUBMODELS);
  expect(result.steps).toBe(SUBMODELS * STEPS_PER_SUBMODEL);
});
