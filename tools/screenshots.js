// Documentation screenshots: light and dark, desktop and phone.
//   npm run screenshots            (SHOTS_OUT=<dir> to write elsewhere)
// Writes docs/screenshots/*.png. Demo content only: no real names, places or own models.
// CI runs this after the tests and uploads the folder as the "screenshots" artifact; the committed
// pictures come from that artifact, so WebGL is the same software renderer for everyone.
import { chromium } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { startServer } from './serve.js';

const root = resolve(import.meta.dirname, '..');
const out = resolve(root, process.env.SHOTS_OUT || 'docs/screenshots');
const PORT = 8124;
// a small synthetic parts library (hand-written fixtures) and a demo model made of its parts
const LIBRARY = resolve(root, 'tools/demo-library');
const DEMO_MODEL = [
  ['3001.dat', 4, -40, -24, 0], ['3001.dat', 4, 40, -24, 0], ['3001.dat', 1, 0, -48, 0],
  ['3003.dat', 14, -20, -72, 0], ['3004.dat', 2, 20, -72, 10], ['3020.dat', 15, 0, -80, 0],
  ['3005.dat', 4, 10, -104, 10], ['3022.dat', 14, 100, -8, 60], ['3024.dat', 2, -110, -8, 70],
].map(([part, colour, x, y, z]) => ({ part, colour, position: { x, y, z } }));

const SHOTS = [
  { name: 'desktop-light', width: 1280, height: 800, colorScheme: 'light' },
  { name: 'desktop-dark', width: 1280, height: 800, colorScheme: 'dark' },
  { name: 'phone-light', width: 390, height: 844, colorScheme: 'light', mobile: true },
  { name: 'phone-dark', width: 390, height: 844, colorScheme: 'dark', mobile: true },
  { name: 'desktop-light-de', width: 1280, height: 800, colorScheme: 'light', locale: 'de-DE' },
  { name: 'phone-light-de', width: 390, height: 844, colorScheme: 'light', mobile: true, locale: 'de-DE' },
  { name: 'tablet-light', width: 820, height: 1180, colorScheme: 'light', touch: true },
  { name: 'tablet-dark', width: 820, height: 1180, colorScheme: 'dark', touch: true },
];
// a child's profile in kids mode (#100, #104); demo names only
const KIDS = JSON.stringify({ active: 'p1', list: [{ id: 'main', name: 'Family', kids: false }, { id: 'p1', name: 'Mia', kids: true }] });

mkdirSync(out, { recursive: true });
const server = await startServer({ port: PORT, root: resolve(root, 'public') });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
try {
  for (const shot of SHOTS) {
    const context = await browser.newContext({
      viewport: { width: shot.width, height: shot.height },
      deviceScaleFactor: shot.mobile ? 2 : 1,
      isMobile: !!shot.mobile,
      hasTouch: !!(shot.mobile || shot.touch),
      colorScheme: shot.colorScheme,
      locale: shot.locale ?? 'en-US', // the interface follows the browser's language (#99)
      serviceWorkers: 'block', // the demo library is served through page.route()
    });
    const page = await context.newPage();
    await page.goto(`http://127.0.0.1:${PORT}/`);
    await page.waitForSelector('html[data-ready="true"]');
    await page.waitForFunction(() => !window.studbench.view || window.studbench.view.frames > 0);
    await page.screenshot({ path: resolve(out, `${shot.name}.png`) });
    console.log(`${shot.name}.png`);

    // the same page with the demo library and the demo model placed
    await page.route('**/ldraw/**', (route) => {
      const path = decodeURIComponent(new URL(route.request().url()).pathname.replace(/^\/ldraw\//, ''));
      try {
        return route.fulfill({ status: 200, contentType: 'text/plain', body: readFileSync(resolve(LIBRARY, path)) });
      } catch {
        return route.fulfill({ status: 404, body: 'Not found' });
      }
    });
    await page.goto(`http://127.0.0.1:${PORT}/`);
    await page.waitForSelector('html[data-library="server"]');
    await page.evaluate((parts) => parts.forEach((p) => window.studbench.editor.model.add(p)), DEMO_MODEL);
    await page.waitForFunction((n) => window.studbench.editor.objects.size === n, DEMO_MODEL.length);
    // every card has its picture (or is known to have none): no placeholder is left
    await page.waitForFunction(() => document.querySelectorAll('.part-tile').length > 0 && !document.querySelector('.part-tile[data-preview="drawing"]'));
    await page.evaluate(() => { window.studbench.view.resetView(); window.studbench.view.render(); }); // framed on the model (#63)
    await page.waitForFunction(() => document.querySelectorAll('.part-tile img:not([hidden])').length >= 4);
    await page.screenshot({ path: resolve(out, `build-${shot.name}.png`), fullPage: !!shot.mobile }); // the phone page scrolls
    console.log(`build-${shot.name}.png`);

    if (shot.locale) { // the build view in another language is enough (#99)
      await context.close();
      continue;
    }
    // the compact bar (#92, #100): the File menu open, then full-screen building
    await page.click('#file-menu-button');
    await page.waitForTimeout(300); // the menu's icons load when it opens
    await page.screenshot({ path: resolve(out, `menu-${shot.name}.png`) });
    console.log(`menu-${shot.name}.png`);
    await page.keyboard.press('Escape');
    await page.evaluate(() => window.studbench.layout.setFull(true));
    await page.waitForTimeout(300);
    await page.screenshot({ path: resolve(out, `fullscreen-${shot.name}.png`) });
    console.log(`fullscreen-${shot.name}.png`);
    await page.evaluate(() => window.studbench.layout.setFull(false));

    // the stability check (#40): the demo's 1 x 1 parts stand on one stud; one part floats
    if (!shot.mobile && !shot.touch) {
      await page.evaluate(() => window.studbench.editor.model.add({ part: '3003.dat', colour: 1, position: { x: -120, y: -72, z: -80 } }));
      await page.waitForFunction((n) => window.studbench.editor.objects.size === n, DEMO_MODEL.length + 1);
      await page.click('#tools-menu-button');
      await page.click('#stability-open');
      await page.waitForFunction(() => window.studbench.stability.marks > 0);
      await page.screenshot({ path: resolve(out, `stability-${shot.name}.png`) });
      console.log(`stability-${shot.name}.png`);

      // building instructions (#44): the second step of the demo model, its parts listed
      await page.click('#stability-close');
      await page.click('#tools-menu-button');
      await page.click('#steps-open');
      await page.waitForFunction(() => /^Step 1 of/.test(document.getElementById('step-label').textContent));
      await page.click('#step-next');
      await page.waitForFunction(() => window.studbench.instructions.marks > 0 && /^Step 2 of/.test(document.getElementById('step-label').textContent));
      await page.waitForFunction(() => [...document.querySelectorAll('#step-parts img')].every((img) => img.complete && img.src));
      await page.screenshot({ path: resolve(out, `instructions-${shot.name}.png`) });
      console.log(`instructions-${shot.name}.png`);

      // connections (#45): a Technic pin about to go into the hole of a Technic brick
      await page.click('#steps-close');
      await page.evaluate(() => window.studbench.editor.model.add({ part: '3700.dat', colour: 0, position: { x: 0, y: -24, z: -140 } }));
      await page.waitForFunction(() => window.studbench.editor.connectors.get('3700.dat')?.length === 1);
      await page.evaluate(() => { window.studbench.view.resetView(); window.studbench.view.render(); }); // framed with the new brick
      await page.fill('#part-search', '3673');
      await page.click('.part-tile[data-part="3673.dat"]');
      await page.waitForFunction(() => window.studbench.editor.state.ghost && window.studbench.editor.connectors.get('3673.dat')?.length === 2);
      for (const z of [-152, -150]) {
        const p = await page.evaluate((q) => window.studbench.editor.screenPoint(q), { x: 0, y: -14, z });
        await page.mouse.move(p.x, p.y, { steps: 2 });
      }
      await page.waitForFunction(() => document.getElementById('ghost-status').textContent === 'connects here', null, { timeout: 10000 })
        .catch(() => console.warn('connections: the ghost did not connect'));
      await page.screenshot({ path: resolve(out, `connections-${shot.name}.png`) });
      console.log(`connections-${shot.name}.png`);

      // the baseplate (#96): a green 48 x 48 plate, the panel open
      await page.keyboard.press('Escape');
      await page.click('#tools-menu-button');
      await page.click('#baseplate-open');
      await page.click('#baseplate-sizes button[data-width="48"]');
      await page.click('#baseplate-colours button[data-colour="2"]');
      await page.evaluate(() => { window.studbench.view.resetView(); window.studbench.view.render(); });
      await page.screenshot({ path: resolve(out, `baseplate-${shot.name}.png`) });
      console.log(`baseplate-${shot.name}.png`);
      await page.click('#baseplate-close');
    }
    // kids mode (#100) and the profile pictures (#104)
    await page.evaluate((k) => { localStorage.setItem('studbench.profiles', k); }, KIDS);
    await page.reload();
    await page.waitForSelector('html[data-library="server"]');
    await page.evaluate((parts) => parts.forEach((p) => window.studbench.editor.model.add(p)), DEMO_MODEL);
    // the picture groups (#98): every tile has its picture or keeps its emoji
    await page.waitForFunction(() => document.querySelectorAll('.group-tile').length > 0 && document.querySelectorAll('.group-tile[data-preview]').length === document.querySelectorAll('.group-tile').length);
    await page.evaluate(() => { window.studbench.view.resetView(); window.studbench.view.render(); });
    await page.screenshot({ path: resolve(out, `kids-${shot.name}.png`) });
    console.log(`kids-${shot.name}.png`);
    // inside a group: big pictures of the parts, the breadcrumbs and the colour swatches
    await page.click('.group-tile[data-group="bricks"]');
    await page.waitForFunction(() => document.querySelectorAll('.part-tile').length > 0 && !document.querySelector('.part-tile[data-preview="drawing"]'));
    await page.screenshot({ path: resolve(out, `kids-bricks-${shot.name}.png`) });
    console.log(`kids-bricks-${shot.name}.png`);
    await page.click('#kids-home');
    await page.click('#profile-badge');
    await page.screenshot({ path: resolve(out, `profiles-${shot.name}.png`) });
    console.log(`profiles-${shot.name}.png`);
    await context.close();
  }
} finally {
  await browser.close();
  server.close();
}
