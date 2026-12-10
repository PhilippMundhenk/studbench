import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { ORIGIN, VIEWS, answer, createRenderer, viewAngles } from '../../tools/mcp/render.js';
import { openLibrary } from '../../tools/mcp/library.js';
import { drawn, opened, pdfInPage, pictureInPage, seedStorage } from '../../tools/mcp/in-page.js';

const library = openLibrary(resolve(import.meta.dirname, '../../tools/demo-library'));

test('viewAngles: named views, angles, and a clear error for others', () => {
  assert.deepEqual(viewAngles(), { azimuth: 35, elevation: 35 });
  assert.deepEqual(viewAngles('front'), { azimuth: 0, elevation: 20 });
  assert.deepEqual(viewAngles('home', { azimuth: 90 }), { azimuth: 90, elevation: 30 });
  assert.deepEqual(viewAngles('home', { elevation: 120 }), { azimuth: 0, elevation: 89 });
  assert.deepEqual(viewAngles('top', { azimuth: undefined, elevation: undefined }), { azimuth: 0, elevation: 89 });
  assert.throws(() => viewAngles('below'), /Unknown view "below"/);
  assert.equal(Object.keys(VIEWS).length, 6);
});

test('the page gets the app, the library and config.json from disk, nothing else', async () => {
  const config = { baseplate: '16x16' };
  const get = (path) => answer(`${ORIGIN}${path}`, { library, config });
  assert.deepEqual(await get('/config.json'), { status: 200, contentType: 'application/json', body: '{"baseplate":"16x16"}' });
  const part = await get('/ldraw/parts/3001.dat');
  assert.equal(part.status, 200);
  assert.match(part.body, /Brick 2 x 4/);
  assert.equal((await get('/ldraw/parts/nope.dat')).status, 404);
  assert.equal((await get('/api/models?op=list')).status, 404);
  const page = await get('/');
  assert.equal(page.contentType, 'text/html; charset=utf-8');
  assert.match(String(page.body), /<title>Studbench<\/title>/);
  assert.equal((await get('/js/main.js')).contentType, 'text/javascript; charset=utf-8');
  assert.equal((await get('/icons/icon-192.png')).contentType, 'image/png');
  assert.equal((await get('/vendor/three/LICENSE')).contentType, 'application/octet-stream');
  assert.equal((await get('/nothing.js')).status, 404);
  assert.equal((await get('/..%2fpackage.json')).status, 403);
  assert.equal((await answer('https://example.org/x.js', { library, config })).status, 403);
});

function fakeBrowser(result = 'QUJD') {
  const log = [];
  const browser = {
    closed: false,
    async newContext(options) {
      log.push(['context', options]);
      let handler = null;
      return {
        async route(pattern, fn) { handler = fn; },
        async addInitScript(fn, arg) { log.push(['init', fn, arg]); },
        async newPage() {
          return {
            setDefaultTimeout(ms) { log.push(['timeout', ms]); },
            async goto(url) {
              log.push(['goto', url]);
              const fulfilled = [];
              for (const url2 of [`${ORIGIN}/config.json`, `${ORIGIN}/ldraw/LDConfig.ldr`]) {
                await handler({ request: () => ({ url: () => url2 }), fulfill: async (r) => fulfilled.push(r) });
              }
              log.push(['served', fulfilled.map((r) => r.status)]);
            },
            async waitForFunction(fn) { log.push(['wait', fn]); },
            async evaluate(fn, arg) {
              log.push(['evaluate', fn, arg]);
              if (typeof result === 'function') return result(fn);
              return fn === drawn ? undefined : result;
            },
          };
        },
        async close() { log.push(['closed']); },
      };
    },
    async close() { browser.closed = true; },
  };
  return { browser, log };
}

test('a picture opens the app with the model, waits until it is drawn and captures the view', async () => {
  const { browser, log } = fakeBrowser();
  let launches = 0;
  const renderer = createRenderer({ library, appConfig: { baseplate: '32x32' }, launch: async () => { launches += 1; return browser; }, timeout: 5000 });
  assert.equal(await renderer.picture({ name: 'House', text: '0 House\n', view: 'front', width: 320, height: 200 }), 'QUJD');
  assert.deepEqual(log[0], ['context', { viewport: { width: 320, height: 200 }, serviceWorkers: 'block', colorScheme: 'light', locale: 'en-US' }]);
  assert.deepEqual(log.find((l) => l[0] === 'init').slice(1), [seedStorage, ['House', '0 House\n']]);
  assert.deepEqual(log.find((l) => l[0] === 'served')[1], [200, 200]);
  assert.equal(log.find((l) => l[0] === 'wait')[1], opened);
  assert.deepEqual(log.find((l) => l[0] === 'evaluate' && l[1] === pictureInPage).slice(2), [[0, 20]]);
  assert.ok(log.some((l) => l[0] === 'closed'), 'the context is closed again');
  assert.equal(await renderer.pdf({ name: 'House', text: '0 House\n', dark: true }), 'QUJD');
  assert.deepEqual(log.filter((l) => l[0] === 'context')[1][1].viewport, { width: 1024, height: 768 });
  assert.equal(log.filter((l) => l[0] === 'context')[1][1].colorScheme, 'dark');
  assert.ok(log.some((l) => l[0] === 'evaluate' && l[1] === pdfInPage));
  assert.equal(launches, 1, 'one browser for every picture');
  await renderer.close();
  assert.equal(browser.closed, true);
  await renderer.close();
  await assert.rejects(renderer.picture({ name: 'x', text: '', view: 'below' }), /Unknown view/);
});

test('an error in the page closes the context and reaches the caller', async () => {
  const { browser, log } = fakeBrowser((fn) => { if (fn !== drawn) throw new Error('the PDF could not be made'); });
  const renderer = createRenderer({ library, launch: async () => browser });
  await assert.rejects(renderer.pdf({ name: 'x', text: '' }), /could not be made/);
  assert.ok(log.some((l) => l[0] === 'closed'));
});
