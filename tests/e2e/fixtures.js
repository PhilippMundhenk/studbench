// Shared helpers for the browser tests.
//
// Coverage: V8 coverage of every page is written to coverage/v8 in the format c8 reads (the
// same as NODE_V8_COVERAGE), with the served URLs mapped back to the files in public/.
// `npm run coverage` then merges it with the unit tests and applies one gate per file.
import { test as base, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = resolve(import.meta.dirname, '../..');
const COVERAGE = resolve(ROOT, 'coverage/v8');
let n = 0;

export const test = base.extend({
  page: async ({ page, browserName }, use) => {
    const errors = [];
    page.on('pageerror', (err) => errors.push(err));
    // the app never uses the browser's own confirm(), alert() or prompt() (#109)
    page.on('dialog', (dialog) => {
      errors.push(new Error(`native ${dialog.type()} dialog: ${dialog.message()}`));
      dialog.dismiss().catch(() => {});
    });
    const coverage = browserName === 'chromium';
    // V8 drops a page's counters when it navigates, so take a snapshot before every goto()
    // and reload() and write them all at the end
    const snapshots = [];
    const snapshot = async () => {
      if (!coverage) return;
      snapshots.push(...await page.coverage.stopJSCoverage());
      await page.coverage.startJSCoverage({ resetOnNavigation: false });
    };
    for (const name of ['goto', 'reload']) {
      const original = page[name].bind(page);
      page[name] = async (...args) => {
        await snapshot();
        return original(...args);
      };
    }
    // the first-start gesture help on touch screens (#139) is seen: it would cover the view in every
    // touch test; gestures.spec.js takes the mark away for its own tests
    await page.addInitScript(() => { try { localStorage.setItem('studbench.gestureHelp', 'seen'); } catch { /* storage off */ } });
    if (coverage) await page.coverage.startJSCoverage({ resetOnNavigation: false });
    await use(page);
    expect(errors, 'no script errors on the page').toEqual([]);
    if (!coverage) return;
    await snapshot();
    const result = snapshots
      .filter((e) => /^\/js\/[\w/-]+\.js$/.test(new URL(e.url).pathname))
      .map((e) => ({
        scriptId: e.scriptId,
        url: pathToFileURL(resolve(ROOT, 'public', new URL(e.url).pathname.slice(1))).href,
        functions: e.functions,
      }));
    mkdirSync(COVERAGE, { recursive: true });
    n += 1;
    writeFileSync(resolve(COVERAGE, `coverage-e2e-${process.env.PW_SHARD || 0}-${process.pid}-${n}.json`), JSON.stringify({ result }));
  },
});

/**
 * How long a test waits for the app's own signals that the parts library is there, the parts are
 * drawn or the cache is written (#140). A slow runner needs more than the default 5 s; the waits
 * end as soon as the signal comes, so a fast run is not slower.
 */
export const LOAD = { timeout: 20000 };

/** Opens the app and waits until main.js has finished starting. */
export async function ready(page, path = '/') {
  await page.goto(path);
  await expect(page.locator('html')).toHaveAttribute('data-ready', 'true', LOAD);
}

/**
 * The number of parts in the scene once every part the model holds is drawn (the editor's drawn(), #140).
 * Right after a goto() or reload() main.js may still be starting (its awaits: language, config) and
 * there is no editor yet (#207): it waits for the app's own signal that it has started first.
 */
export const drawn = async (page) => {
  await page.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, LOAD);
  return page.evaluate(async () => {
    const { editor } = window.studbench;
    await editor.drawn();
    return editor.objects.size;
  });
};

/**
 * Waits for n frames of the page: for a check that something did NOT change (a stopped spin, a kept
 * colour), counted in frames the page drew rather than in milliseconds (#140).
 */
export const frames = (page, n = 10) => page.evaluate((count) => new Promise((done) => {
  const next = () => (count-- > 0 ? requestAnimationFrame(next) : done());
  next();
}), n);

/** Waits until the parts cache has written every file it read to IndexedDB (#140). */
export const cacheWritten = (page) => page.evaluate(() => window.studbench.library.source.cache.flush());

/**
 * Target sizes (#176): sub-pixel layout can make a 56 px box measure 55.99997 px, so every size check
 * allows this much less than the minimum. Fix the checks, not the buttons.
 */
export const SIZE_TOLERANCE = 0.5;

/** Expects a size in px of at least `min` (kids 56, touch 48), within SIZE_TOLERANCE (#176). */
export const atLeast = (value, min, message) => expect(value, message).toBeGreaterThanOrEqual(min - SIZE_TOLERANCE);

/** Runs axe on the page and expects no violations. */
export async function axe(page) {
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((node) => node.target).join(', ')}`)).toEqual([]);
}

/** An action of the File or Tools menu (#92), found by its name even while the menu is closed. */
export const menuItem = (page, name) => page.locator(`.tool-menu-list button[aria-label="${name}"]`);

/** Clicks an action of the File or Tools menu, opening the menu first when it is closed (kids mode shows them all). */
export async function action(page, name) {
  const item = menuItem(page, name);
  if (!(await item.isVisible())) await page.locator('.tool-menu', { has: item }).locator('.tool-menu-button').click();
  await item.click();
}

/** Answers the app's own question (#109): true (✓), false (✗) or a text for a question with a field. */
export async function answer(page, reply = true, contains = '') {
  const dialog = page.locator('#ask');
  await expect(dialog).toBeVisible();
  if (contains) await expect(dialog).toContainText(contains);
  if (typeof reply === 'string') await page.locator('#ask-input').fill(reply);
  await page.locator(reply === false ? '#ask-cancel' : '#ask-ok').click();
  await expect(dialog).toBeHidden();
}

export { expect };
