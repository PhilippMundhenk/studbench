// Minifigures (#162, #184), by touch on a tablet in kids mode: the Figures group shows the assembled hips
// and legs and torsos with arms first; a figure takes three taps (legs, body, head), then hair goes on the
// head and a tool into a hand; everything is held (nothing floats); Paint recolours the torso but not its
// yellow hands; the autosaved model comes back with every part where it was.
import { test, expect, ready, axe, frames, LOAD, drawn } from './fixtures.js';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { noWords } from './guard.js';
import { FIXTURE_LIBRARY } from '../helpers/zip.js';

const KIDS = JSON.stringify({ active: 'p1', list: [{ id: 'main', name: 'Family', kids: false }, { id: 'p1', name: 'Mia', kids: true }] });
const LIST = JSON.parse(readFileSync(new URL('../../public/data/kids-parts.json', import.meta.url), 'utf8'));
// the names the LDraw library gives the small set's figure parts (the fixture library has stand-ins of a few)
const NAMES = {
  '73200b-f1.dat': 'Minifig Hips and Legs (Standing)', '76382p00.dat': 'Minifig Torso with Arms and Yellow Hands Pattern',
  '76382p1f.dat': 'Minifig Torso with Arms and Hands with Buttons and Police Badge Plain Pattern', '76382p21.dat': 'Minifig Torso with Arms and Hands with Fire Fighter Five Button Pattern',
  '76382p97.dat': 'Minifig Torso with Arms and Hands with Shirt with Red Collar and Spaceship Orbiting Classic Space Helmet Pattern',
  '76382p42.dat': 'Minifig Torso with Arms and Hands with Castle Crossed Pikes Pattern', '76382p2a.dat': 'Minifig Torso with Arms and Hands with Chef Pattern',
  '76382p8i.dat': 'Minifig Torso with Arms and Yellow Hands with Construction Safety Vest with Reflective Stripes Pattern',
  '3626c.dat': 'Minifig Head with Hollow Stud', '41879a.dat': 'Minifig Hips and Legs Short without Hole', '3901.dat': 'Minifig Hair Male',
  '40251.dat': 'Minifig Hair Long Wavy', '62696.dat': 'Minifig Hair Ponytail with Long Bangs', '92081.dat': 'Minifig Hair Combed Front to Rear',
  '3624.dat': 'Minifig Police Hat', '3833.dat': 'Minifig Construction Helmet', '3834.dat': 'Minifig Fire Helmet', '3844.dat': 'Minifig Helmet Castle with Neck Protector',
  '86035.dat': 'Minifig Cap with Short Arched Peak', '4524.dat': 'Minifig Cape', '3899.dat': 'Minifig Cup', '4079.dat': 'Minifig Seat 2 x 2', '3837.dat': 'Minifig Shovel',
  '4332.dat': 'Minifig Broom', '95330.dat': 'Minifig Axe', '3959.dat': 'Minifig Torch', '33054.dat': 'Minifig Mug',
  // the single body parts: only from the medium size on
  '973.dat': 'Minifig Torso', '3815b.dat': 'Minifig Hips', '3818.dat': 'Minifig Arm Right', '3820.dat': 'Minifig Hand',
};
const INDEX = ['3001.dat\tBrick  2 x  4\t\tPart', ...Object.entries(NAMES).map(([part, name]) => `${part}\t${name}\t\tPart`)].join('\n');

async function start(page) {
  await page.addInitScript((k) => { if (!localStorage.getItem('studbench.profiles')) localStorage.setItem('studbench.profiles', k); }, KIDS);
  await page.route('**/ldraw/**', (route) => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname.replace(/^\/ldraw\//, ''));
    if (path === 'studbench-parts.tsv') return route.fulfill({ status: 200, contentType: 'text/tab-separated-values', body: INDEX });
    try {
      return route.fulfill({ status: 200, contentType: 'text/plain', body: readFileSync(join(FIXTURE_LIBRARY, path)) });
    } catch {
      return route.fulfill({ status: 404, body: 'Not found' });
    }
  });
  await ready(page);
  await expect(page.locator('html')).toHaveAttribute('data-library', 'server', LOAD);
  await expect(page.locator('html')).toHaveAttribute('data-kids', 'true');
  await expect.poll(() => page.evaluate(() => window.studbench.partIndex?.length ?? 0), LOAD).toBeGreaterThan(0);
  await page.evaluate(() => window.studbench.palette.kidsReady);
}

// real touch events through the browser
async function fingers(page) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  return {
    async tap(x, y) { await send('touchStart', [[x, y]]); await send('touchEnd', []); await frames(page, 2); },
    async on(locator) {
      await locator.scrollIntoViewIfNeeded();
      const b = await locator.boundingBox();
      await this.tap(b.x + b.width / 2, b.y + b.height / 2);
    },
  };
}

const run = (page, fn, arg) => page.evaluate(fn, arg);
const at = (page, p) => run(page, (q) => window.studbench.editor.screenPoint(q), p);
const size = (page) => run(page, () => window.studbench.editor.model.size);
const mode = (page) => run(page, () => window.studbench.editor.state.mode);
const parts = (page) => run(page, () => window.studbench.editor.model.parts.map(({ part, colour, position, rotation }) => ({ part, colour, position, rotation })));
const add = (a, b) => ({ x: Math.round((a.x + b.x) * 1000) / 1000 + 0, y: Math.round((a.y + b.y) * 1000) / 1000 + 0, z: Math.round((a.z + b.z) * 1000) / 1000 + 0 });
const group = (page, id) => page.locator(`.group-tile[data-group="${id}"]`);
const sub = (page, id) => page.locator(`.group-tile[data-subgroup="${id}"]`);
const tile = (page, part) => page.locator(`.part-tile[data-part="${part}"]`);

/** Picks a figure part by touch: home, Figures, its sub-group, its tile; waits for its ghost and joints. */
async function pick(page, touch, subgroup, part) {
  await touch.on(page.locator('#kids-home'));
  await touch.on(group(page, 'figures'));
  await touch.on(sub(page, subgroup));
  await touch.on(tile(page, part));
  await expect.poll(() => run(page, () => {
    const { state } = window.studbench.editor;
    return state.mode === 'placing' && state.ghost ? state.spec.part : '';
  }), LOAD).toBe(part);
  await expect.poll(() => run(page, (p) => window.studbench.editor.connectors.get(p)?.length, part), LOAD).toBeGreaterThan(0);
}

/** Taps the view at a point of the model until one more part is there; gives that part. */
async function tapAt(page, touch, point) {
  const before = await size(page);
  await page.evaluate(() => document.getElementById('workspace').scrollIntoView({ block: 'center' }));
  const screen = await at(page, point);
  expect(await page.evaluate((p) => document.elementFromPoint(p.x, p.y)?.id === 'scene', screen), 'nothing covers the view there').toBe(true);
  await expect(async () => {
    if ((await size(page)) === before) await touch.tap(screen.x, screen.y);
    expect(await size(page)).toBe(before + 1);
  }).toPass({ timeout: 15000 });
  return (await parts(page)).at(-1);
}

test.describe('a minifigure by touch on a tablet, kids mode', () => {
  test.use({ viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true });

  test('Figures shows the assembled parts first; legs, body, head, hair and a tool snap; Paint keeps the hands; it comes back', async ({ page }) => {
    test.setTimeout(120000);
    await start(page);
    const touch = await fingers(page);

    // the Figures group: the assembled parts first, plain ones before the printed bodies; no single body parts
    await touch.on(group(page, 'figures'));
    const subs = await page.locator('.group-tile[data-subgroup]').evaluateAll((t) => t.map((x) => x.dataset.subgroup));
    expect(subs[0]).toBe('assembled');
    await touch.on(sub(page, 'assembled'));
    const shown = await page.locator('.part-tile').evaluateAll((t) => t.map((x) => x.dataset.part));
    expect(shown.slice(0, 2)).toEqual(['73200b-f1.dat', '76382p00.dat']);
    for (const part of Object.keys(LIST.groups.figures.picked)) expect(shown, part).toContain(part);
    expect(shown.length).toBeLessThanOrEqual(24);
    for (const part of LIST.groups.figures.medium) expect(shown, part).not.toContain(part);
    for (const s of await page.locator('.part-tile').all()) expect(Math.min(...Object.values(await s.boundingBox()).slice(2))).toBeGreaterThanOrEqual(55.5);
    await noWords(page, 'assembled figures');
    await axe(page);

    // 1. legs on the plate
    await pick(page, touch, 'assembled', '73200b-f1.dat');
    const legs = await tapAt(page, touch, { x: 0, y: 0, z: 0 });
    expect(legs.position.y).toBe(-40); // standing on the plate
    // 2. the body on the hips: the torso's bottom is 32 below its top
    await pick(page, touch, 'assembled', '76382p00.dat');
    const body = await tapAt(page, touch, legs.position);
    expect(body).toMatchObject({ part: '76382p00.dat', position: add(legs.position, { x: 0, y: -32, z: 0 }), rotation: legs.rotation });
    // 3. the head on the neck
    await pick(page, touch, 'heads', '3626c.dat');
    const head = await tapAt(page, touch, add(body.position, { x: 0, y: -4, z: 0 }));
    expect(head).toMatchObject({ part: '3626c.dat', position: add(body.position, { x: 0, y: -24, z: 0 }), rotation: legs.rotation });
    // hair on the head's stud
    await pick(page, touch, 'hats', '3901.dat');
    const hair = await tapAt(page, touch, add(head.position, { x: 0, y: -2, z: 0 }));
    expect(hair).toMatchObject({ part: '3901.dat', position: head.position });
    // a shovel in the right hand: the hand's grip, the handle 30 below the shovel's origin
    await pick(page, touch, 'tools', '3837.dat');
    const grip = add(body.position, { x: -24.779, y: 33.088, z: -17.476 });
    const shovel = await tapAt(page, touch, grip);
    expect(shovel).toMatchObject({ part: '3837.dat', position: add(grip, { x: 0, y: -30, z: 0 }) });
    await touch.on(page.locator('#place-done'));
    await expect.poll(() => mode(page)).toBe('idle');

    // every part is held by its joint: nothing floats
    expect(await run(page, () => window.studbench.editor.joints())).toEqual([{ a: 1, b: 2 }, { a: 2, b: 3 }, { a: 3, b: 4 }, { a: 2, b: 5 }]);
    const check = () => run(page, async () => {
      const { checkStability } = await import('/js/stability.js');
      const { editor } = window.studbench;
      return checkStability(editor.model.parts, (p) => editor.sizes.get(p), editor.joints());
    });
    expect(await check()).toEqual({ floating: [], weak: [] });

    // Paint the body: the torso and arms take the colour, the hands stay yellow (colour 14 in the file)
    const id = 2;
    await page.evaluate(() => document.getElementById('workspace').scrollIntoView({ block: 'center' }));
    const middle = await at(page, add(body.position, { x: 0, y: 16, z: -10 }));
    await expect(async () => {
      await touch.tap(middle.x, middle.y);
      expect(await run(page, () => [...window.studbench.editor.state.selection])).toEqual([id]);
    }).toPass({ timeout: 15000 });
    await touch.on(page.locator('#touch-bar [data-action="paint"]'));
    const swatch = page.locator('#paint-picker .paint-swatch:not([data-colour="14"]):not([aria-pressed="true"])').first();
    const colour = Number(await swatch.getAttribute('data-colour'));
    await touch.on(swatch);
    await expect.poll(() => run(page, (i) => window.studbench.editor.model.get(i).colour, id)).toBe(colour);
    await expect.poll(() => run(page, (i) => window.studbench.editor.coloursOf(i), id), LOAD).toEqual([String(colour), '14'].sort((a, b) => a - b));

    // the autosaved model comes back with every part where it was
    const before = await parts(page);
    await expect(page.locator('html')).toHaveAttribute('data-autosave', 'saved', LOAD);
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-kids', 'true', LOAD);
    await expect.poll(() => drawn(page), LOAD).toBe(before.length);
    expect(await parts(page)).toEqual(before);
    await expect.poll(() => run(page, () => window.studbench.editor.joints().length), LOAD).toBe(4);
    expect(await check()).toEqual({ floating: [], weak: [] });
  });
});
