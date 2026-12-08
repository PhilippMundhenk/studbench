// Documentation screenshots: light and dark, desktop and phone.
//   npm run screenshots            (SHOTS_OUT=<dir> to write elsewhere)
// Writes docs/screenshots/*.png. Demo content only: no real names, places or own models.
// CI runs this after the tests and uploads the folder as the "screenshots" artifact; the committed
// pictures come from that artifact, so WebGL is the same software renderer for everyone.
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { startServer } from './serve.js';

const root = resolve(import.meta.dirname, '..');
const out = resolve(root, process.env.SHOTS_OUT || 'docs/screenshots');
const PORT = 8124;

const SHOTS = [
  { name: 'desktop-light', width: 1280, height: 800, colorScheme: 'light' },
  { name: 'desktop-dark', width: 1280, height: 800, colorScheme: 'dark' },
  { name: 'phone-light', width: 390, height: 844, colorScheme: 'light', mobile: true },
  { name: 'phone-dark', width: 390, height: 844, colorScheme: 'dark', mobile: true },
];

mkdirSync(out, { recursive: true });
const server = await startServer({ port: PORT, root: resolve(root, 'public') });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
try {
  for (const shot of SHOTS) {
    const context = await browser.newContext({
      viewport: { width: shot.width, height: shot.height },
      deviceScaleFactor: shot.mobile ? 2 : 1,
      isMobile: !!shot.mobile,
      hasTouch: !!shot.mobile,
      colorScheme: shot.colorScheme,
    });
    const page = await context.newPage();
    await page.goto(`http://127.0.0.1:${PORT}/`);
    await page.waitForSelector('html[data-ready="true"]');
    await page.waitForFunction(() => !window.studbench.view || window.studbench.view.frames > 0);
    await page.screenshot({ path: resolve(out, `${shot.name}.png`) });
    await context.close();
    console.log(`${shot.name}.png`);
  }
} finally {
  await browser.close();
  server.close();
}
