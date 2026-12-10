// Pictures and PDF instructions for the MCP server (#147): the app itself (public/index.html, its
// three.js scene, lights and colours) runs in headless Chromium, so the AI sees exactly what Studbench
// shows. Nothing listens on a port: every request of the page is answered from disk through
// page.route (the app from public/, the parts library from the library folder, config.json made
// here); anything else is refused, so the page cannot reach the network.
//
// Chromium comes from playwright-core: the browser Playwright installed, or STUDBENCH_MCP_CHROMIUM
// (the -mcp image sets it). `launch` can be replaced (tests).
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { drawn, opened, pdfInPage, pictureInPage, seedStorage } from './in-page.js';

export const ORIGIN = 'http://localhost:9';
const PUBLIC = resolve(import.meta.dirname, '../../public');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json',
};

/** Named views: azimuth (0 = front, 90 = right) and elevation in degrees. */
export const VIEWS = Object.freeze({
  front: [0, 20], back: [180, 20], left: [-90, 20], right: [90, 20], top: [0, 89], home: [35, 35],
});

/** The camera angles for a view name or { azimuth, elevation }; an error text for others. */
export function viewAngles(view = 'home', angle = null) {
  if (angle && (Number.isFinite(angle.azimuth) || Number.isFinite(angle.elevation))) {
    const elevation = Math.max(-89, Math.min(89, angle.elevation ?? 30));
    return { azimuth: angle.azimuth ?? 0, elevation };
  }
  if (!(view in VIEWS)) throw new Error(`Unknown view "${view}". Use one of ${Object.keys(VIEWS).join(', ')}, or an angle.`);
  const [azimuth, elevation] = VIEWS[view];
  return { azimuth, elevation };
}

/** The answer to one request of the page: { status, contentType, body }. */
export async function answer(url, { library, config }) {
  const path = decodeURIComponent(new URL(url).pathname);
  if (!url.startsWith(`${ORIGIN}/`)) return { status: 403, contentType: 'text/plain', body: 'offline' };
  if (path === '/config.json') return { status: 200, contentType: 'application/json', body: JSON.stringify(config) };
  if (path.startsWith('/ldraw/')) {
    const text = await library.read(path.slice('/ldraw/'.length));
    return text === null ? { status: 404, contentType: 'text/plain', body: 'Not found' } : { status: 200, contentType: 'text/plain; charset=utf-8', body: text };
  }
  if (path.startsWith('/api/')) return { status: 404, contentType: 'text/plain', body: 'Not found' };
  let file = normalize(join(PUBLIC, path === '/' ? 'index.html' : path));
  if (!file.startsWith(PUBLIC + sep)) return { status: 403, contentType: 'text/plain', body: 'Forbidden' };
  try {
    return { status: 200, contentType: TYPES[extname(file)] ?? 'application/octet-stream', body: await readFile(file) };
  } catch {
    return { status: 404, contentType: 'text/plain', body: 'Not found' };
  }
}

async function defaultLaunch() {
  const { chromium } = await import('playwright-core');
  try {
    return await chromium.launch({
      executablePath: process.env.STUDBENCH_MCP_CHROMIUM || undefined,
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
    });
  } catch (err) {
    throw new Error(`Rendering needs headless Chromium, which did not start (${err.message.split('\n')[0]}). Install it with "npx playwright-core install --with-deps chromium", set STUDBENCH_MCP_CHROMIUM, or use the -mcp image.`, { cause: err });
  }
}

/**
 * A renderer: { picture({ name, text, view, angle, width, height }), pdf({ name, text }), close() }.
 * `library` from library.js; `appConfig` the config the page gets (baseplate defaults).
 */
export function createRenderer({ library, appConfig = {}, launch = defaultLaunch, timeout = 60000 } = {}) {
  let browser = null;
  const config = { ...appConfig, sharedModels: false, studstashUrl: '', ldrawLibraryUrl: 'ldraw/' };

  /** Opens the app with the model as the current one and waits until it is drawn. */
  async function withPage({ name, text, width = 800, height = 600, dark = false }, fn) {
    browser ??= await launch();
    const context = await browser.newContext({ viewport: { width, height }, serviceWorkers: 'block', colorScheme: dark ? 'dark' : 'light', locale: 'en-US' });
    try {
      await context.route('**/*', async (route) => {
        const r = await answer(route.request().url(), { library, config });
        await route.fulfill({ status: r.status, contentType: r.contentType, body: r.body });
      });
      await context.addInitScript(seedStorage, [name, text]);
      const page = await context.newPage();
      page.setDefaultTimeout(timeout);
      await page.goto(`${ORIGIN}/`);
      await page.waitForFunction(opened);
      await page.evaluate(drawn);
      return await fn(page);
    } finally {
      await context.close();
    }
  }

  return {
    async picture({ view = 'home', angle = null, ...model }) {
      const { azimuth, elevation } = viewAngles(view, angle);
      return withPage(model, (page) => page.evaluate(pictureInPage, [azimuth, elevation]));
    },
    async pdf(model) {
      return withPage({ width: 1024, height: 768, ...model }, (page) => page.evaluate(pdfInPage));
    },
    async close() {
      const b = browser;
      browser = null;
      if (b) await b.close();
    },
  };
}
