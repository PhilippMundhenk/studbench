// Renders the PNG icons and the social preview from docs/branding/icon.svg with headless Chromium.
//   node docs/branding/render-icons.mjs [repo-root]      (CHROME=<path> to use another Chromium)
// Writes public/icons/{icon.svg, apple-touch-icon.png, icon-192.png, icon-512.png,
// icon-maskable-512.png} and docs/branding/social-preview.png.
import { chromium } from '@playwright/test';
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(process.argv[2] || resolve(import.meta.dirname, '../..'));
const svg = readFileSync(resolve(root, 'docs/branding/icon.svg'), 'utf8');
const icons = resolve(root, 'public/icons');
mkdirSync(icons, { recursive: true });
copyFileSync(resolve(root, 'docs/branding/icon.svg'), resolve(icons, 'icon.svg'));

const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const page = await browser.newPage();

async function shot(html, width, height, file, transparent = true) {
  await page.setViewportSize({ width, height });
  await page.setContent(`<!doctype html><html><body style="margin:0;background:transparent">${html}</body></html>`);
  await page.screenshot({ path: file, omitBackground: transparent });
}

const img = (size) => svg.replace('width="64" height="64"', `width="${size}" height="${size}"`);
for (const [size, name] of [[180, 'apple-touch-icon.png'], [192, 'icon-192.png'], [512, 'icon-512.png']]) {
  await shot(img(size), size, size, resolve(icons, name));
}
// maskable: full-bleed blue, the drawing inside the 80 % safe zone
const inner = svg.replace(/<rect[^>]*\/>/, '').replace('width="64" height="64"', 'width="400" height="400"');
await shot(`<div style="width:512px;height:512px;background:#2A6FDB;display:grid;place-items:center">${inner}</div>`, 512, 512, resolve(icons, 'icon-maskable-512.png'), false);
// GitHub social preview: icon and name on the brand colour
await shot(`<div style="width:1280px;height:640px;background:#2A6FDB;display:flex;align-items:center;justify-content:center;gap:56px;font-family:system-ui,sans-serif;color:#fff">
  ${img(280)}<div><div style="font-size:112px;font-weight:700;line-height:1">Studbench</div>
  <div style="font-size:40px;margin-top:20px;opacity:.95">Build with bricks in 3D, in your browser</div></div></div>`, 1280, 640, resolve(root, 'docs/branding/social-preview.png'), false);
await browser.close();
console.log('icons written');
