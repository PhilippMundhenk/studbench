import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, ready, axe, action, LOAD, drawn, frames } from './fixtures.js';
import { FIXTURE_LIBRARY } from '../helpers/zip.js';

async function start(page) {
  await page.route('**/ldraw/**', (route) => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname.replace(/^\/ldraw\//, ''));
    try {
      return route.fulfill({ status: 200, contentType: 'text/plain', body: readFileSync(join(FIXTURE_LIBRARY, path)) });
    } catch {
      return route.fulfill({ status: 404, body: 'Not found' });
    }
  });
  await ready(page);
  await expect(page.locator('html')).toHaveAttribute('data-library', 'server', LOAD);
  await page.evaluate(() => window.studbench.editor.model.add({ part: '3001.dat', colour: 4, position: { x: 0, y: -24, z: 0 } }));
  await expect.poll(() => drawn(page), LOAD).toBe(1);
}
const quality = (page) => page.evaluate(() => window.studbench.view.quality);
const camera = (page) => page.evaluate(() => window.studbench.view.camera.position.toArray());

test('soft shadows and environment light are on by default and one checkbox switches them off', async ({ page }) => {
  await start(page);
  expect(await quality(page)).toEqual({ shadows: true, environment: true, mapSize: 1024 });
  expect(await page.evaluate(() => window.studbench.view.scene.environment !== null)).toBe(true);
  await page.locator('.menu summary').click();
  const box = page.getByLabel('Soft shadows and light');
  await expect(box).toBeChecked();
  await box.uncheck();
  expect(await quality(page)).toEqual({ shadows: false, environment: false, mapSize: 0 });
  expect(await page.evaluate(() => window.studbench.view.scene.environment)).toBeNull();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-ready', 'true');
  await expect(page.getByLabel('Soft shadows and light')).not.toBeChecked();
  expect(await quality(page)).toEqual({ shadows: false, environment: false, mapSize: 0 });
  await page.locator('.menu summary').click();
  await page.getByLabel('Soft shadows and light').check();
  expect((await quality(page)).shadows).toBe(true);
});

test('Spin turns the view until it is stopped or the user touches it', async ({ page }) => {
  await start(page);
  await action(page, 'Spin and video…');
  await expect(page.locator('#turntable-panel')).toBeVisible();
  await axe(page);
  const before = await camera(page);
  await page.getByRole('button', { name: 'Spin the view' }).click();
  await expect(page.getByRole('button', { name: 'Stop spinning' })).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(async () => (await camera(page))[0]).not.toBe(before[0]);
  await page.getByRole('button', { name: 'Stop spinning' }).click();
  await expect(page.getByRole('button', { name: 'Spin the view' })).toHaveAttribute('aria-pressed', 'false');
  const stopped = await camera(page);
  await frames(page); // a spin would have turned it by now
  expect(await camera(page)).toEqual(stopped);
  // touching the view stops it too
  await page.getByRole('button', { name: 'Spin the view' }).click();
  await page.locator('#scene').dispatchEvent('pointerdown', { button: 0, pointerId: 1, clientX: 300, clientY: 300 });
  await expect(page.getByRole('button', { name: 'Spin the view' })).toHaveAttribute('aria-pressed', 'false');
  // closing the panel stops it as well
  await page.getByRole('button', { name: 'Spin the view' }).click();
  await page.getByRole('button', { name: 'Close' }).first().click();
  expect(await page.evaluate(() => window.studbench.view.spinning)).toBe(false);
});

test('Save video records one turn as a WebM file and leaves the view as it was', async ({ page }) => {
  test.setTimeout(60000);
  await start(page);
  await page.locator('#model-name').fill('Turn test');
  await action(page, 'Spin and video…');
  const before = await camera(page);
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), page.getByRole('button', { name: 'Save video' }).click()]);
  expect(download.suggestedFilename()).toBe('Turn-test.webm');
  const bytes = readFileSync(await download.path());
  expect(bytes.length).toBeGreaterThan(1000);
  expect(bytes.subarray(0, 4).toString('hex')).toBe('1a45dfa3'); // the EBML header of WebM
  // the clip decodes with its length and the model turns: frames early and late differ (#110)
  // decoded in a blank page: the app's Content-Security-Policy allows no blob: media
  const blank = await page.context().newPage();
  const clip = await blank.evaluate(async (b64) => {
    const data = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const video = Object.assign(document.createElement('video'), { muted: true, preload: 'auto', src: URL.createObjectURL(new Blob([data], { type: 'video/webm' })) });
    video.style.cssText = 'position:fixed;left:0;top:0;width:64px;height:36px';
    document.body.append(video); // a video that is not in the page gets no frames presented
    await new Promise((done, fail) => { video.onloadedmetadata = done; video.onerror = () => fail(new Error('the clip does not decode')); });
    const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
    // the picture at time t: seek, wait until the browser has presented that frame (requestVideoFrameCallback),
    // and draw it; a blank (all one colour) draw means the frame has not arrived yet, so ask again
    const frameAt = async (t) => {
      const presented = new Promise((done) => video.requestVideoFrameCallback(() => done()));
      const seeked = new Promise((done) => { video.onseeked = done; });
      video.currentTime = t;
      await seeked;
      await Promise.race([presented, sleep(2000)]);
      const c = Object.assign(document.createElement('canvas'), { width: 64, height: 36 });
      const g = c.getContext('2d');
      let pixels = [];
      for (let tries = 0; tries < 40; tries += 1) {
        g.drawImage(video, 0, 0, 64, 36);
        pixels = [...g.getImageData(0, 0, 64, 36).data];
        if (pixels.some((v, i) => v !== pixels[i % 4])) break; // more than one colour: a real picture
        await sleep(100);
      }
      return pixels;
    };
    // several moments of the turn: at least two of them must differ (the view turned)
    const frames = [];
    for (const t of [0.2, 1.0, 1.8, 2.6, 3.4]) frames.push(await frameAt(t));
    let diff = 0;
    for (const a of frames) {
      for (const b of frames) {
        let d = 0;
        for (let i = 0; i < a.length; i += 1) d += Math.abs(a[i] - b[i]);
        diff = Math.max(diff, d / a.length);
      }
    }
    return { duration: video.duration, diff };
  }, bytes.toString('base64'));
  await blank.close();
  expect(clip.duration).toBeGreaterThan(3.5);
  expect(clip.duration).toBeLessThan(4.8);
  expect(clip.diff).toBeGreaterThan(1); // the view turned between the two frames
  await expect(page.locator('#turntable-status')).toHaveText('Saved Turn-test.webm, a 4 second turn.');
  await expect(page.locator('#turntable-save')).toBeEnabled();
  const after = await camera(page);
  after.forEach((v, i) => expect(v).toBeCloseTo(before[i], 3));
});
