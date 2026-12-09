// The interface in six languages (#99): the browser's language by default, a choice in the menu per
// profile, and every text of the page filled in.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test, expect, ready, axe } from './fixtures.js';

const texts = (lang) => Object.assign({}, ...['core', 'build', 'files', 'palette', 'tools']
  .map((area) => JSON.parse(readFileSync(resolve(import.meta.dirname, `../../public/i18n/${lang}/${area}.json`), 'utf8'))));
const de = texts('de');
const fr = texts('fr');
const html = (page) => page.locator('html');

test.describe('with a German browser', () => {
  test.use({ locale: 'de-DE' });

  test('the page follows the browser language', async ({ page }) => {
    await ready(page);
    await expect(html(page)).toHaveAttribute('lang', 'de');
    await expect(page.locator('#undo')).toHaveAttribute('aria-label', de['page.undo']);
    await expect(page.locator('#file-menu-button')).toContainText(de['page.file']);
    await expect(page.locator('#language')).toHaveValue('');
    await page.locator('#tools-menu-button').click();
    await axe(page);
  });

  test('the menu sets a language for the profile; another profile keeps its own', async ({ page }) => {
    await ready(page);
    await page.locator('.menu summary').click();
    await Promise.all([page.waitForEvent('load'), page.locator('#language').selectOption('fr')]);
    await expect(html(page)).toHaveAttribute('data-ready', 'true');
    await expect(html(page)).toHaveAttribute('lang', 'fr');
    await expect(page.locator('#undo')).toHaveAttribute('aria-label', fr['page.undo']);
    await page.locator('.menu summary').click();
    await expect(page.locator('#language')).toHaveValue('fr');
    await page.getByLabel(fr['page.name_of_a_new_profile']).fill('Mia');
    await page.locator('#profile-add').click();
    await expect(html(page)).toHaveAttribute('data-kids', 'true');
    await expect(html(page)).toHaveAttribute('lang', 'de'); // the new profile follows the browser: the page reloads
    await expect(html(page)).toHaveAttribute('data-ready', 'true');
    await page.locator('.menu summary').click();
    await Promise.all([page.waitForEvent('load'), page.locator('#profile-select').selectOption('main')]);
    await expect(html(page)).toHaveAttribute('data-ready', 'true');
    await expect(html(page)).toHaveAttribute('lang', 'fr');
  });
});

for (const lang of ['en', 'de', 'es', 'fr', 'hi', 'zh']) {
  test(`every text of the page is there in ${lang}`, async ({ page }) => {
    await page.addInitScript((l) => localStorage.setItem('studbench.language', JSON.stringify({ main: l })), lang);
    await ready(page);
    await expect(html(page)).toHaveAttribute('lang', lang);
    const all = texts(lang);
    const keys = await page.evaluate(() => [...document.querySelectorAll('.toolbars [data-i18n], footer [data-i18n], #about-panel [data-i18n]')].map((e) => [e.dataset.i18n, e.textContent]));
    expect(keys.length).toBeGreaterThan(20);
    for (const [key, text] of keys) expect(text, key).toBe(all[key]);
    expect(await page.evaluate(() => document.body.innerText)).not.toMatch(/\bpage\.[a-z_0-9]+/);
  });
}
