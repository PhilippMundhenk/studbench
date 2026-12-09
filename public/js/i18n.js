// Interface languages (#99), like Studstash: English, German, Spanish, French, Hindi and Chinese.
// The texts live in per-area files, public/i18n/<language>/<area>.json, as flat key → text tables;
// `{name}` marks a value filled in at run time. English is built in (imported as JSON modules, so the
// modules that make messages also work in unit tests); another language is fetched once at start.
// A missing text falls back to English, never to an empty string. The page's own texts carry
// data-i18n (text), data-i18n-html (text with links; our own files only) and data-i18n-attr
// ("aria-label:key title:key2") and are filled in by translatePage().
import core from '../i18n/en/core.json' with { type: 'json' };
import build from '../i18n/en/build.json' with { type: 'json' };
import files from '../i18n/en/files.json' with { type: 'json' };
import palette from '../i18n/en/palette.json' with { type: 'json' };
import tools from '../i18n/en/tools.json' with { type: 'json' };

export const LANGUAGES = { en: 'English', de: 'Deutsch', es: 'Español', fr: 'Français', hi: 'हिन्दी', zh: '中文' };
export const AREAS = ['core', 'build', 'files', 'palette', 'tools'];
export const LANGUAGE_KEY = 'studbench.language';
const EN = { ...core, ...build, ...files, ...palette, ...tools };

let texts = EN;
let current = 'en';

export const language = () => current;

/** The text of a key in the current language, with {placeholders} filled in. */
export function t(key, params = {}) {
  const text = texts[key] ?? EN[key] ?? key;
  return text.replace(/\{(\w+)\}/g, (all, name) => (name in params ? String(params[name]) : all));
}

/** A number written the way the language writes it (1,234 or 1.234). */
export const formatNumber = (n) => new Intl.NumberFormat(current).format(n);

/** The best interface language for a stored choice and the browser's languages ("de-AT" → de). */
export function pickLanguage(stored, browser = []) {
  if (stored in LANGUAGES) return stored;
  for (const tag of browser) {
    const code = String(tag).toLowerCase().split('-')[0];
    if (code in LANGUAGES) return code;
  }
  return 'en';
}

/** The stored choice of a profile ('' when it follows the browser). */
export function readLanguage(storage, profile) {
  try {
    const value = JSON.parse(storage.getItem(LANGUAGE_KEY))?.[profile];
    return value in LANGUAGES ? value : '';
  } catch {
    return '';
  }
}

export function writeLanguage(storage, profile, code) {
  try {
    let all = {};
    try { all = JSON.parse(storage.getItem(LANGUAGE_KEY)) ?? {}; } catch { /* damaged: start again */ }
    storage.setItem(LANGUAGE_KEY, JSON.stringify({ ...all, [profile]: code }));
  } catch {
    // storage full or switched off: the choice lasts until the page is closed
  }
}

/** Loads a language's texts (English needs no loading); a file that fails leaves English for its area. */
export async function setLanguage(code, load = (url) => fetch(url).then((r) => (r.ok ? r.json() : {}))) {
  const lang = code in LANGUAGES ? code : 'en';
  let next = EN;
  if (lang !== 'en') {
    const parts = await Promise.all(AREAS.map((area) => load(new URL(`../i18n/${lang}/${area}.json`, import.meta.url).href).catch(() => ({}))));
    next = Object.assign({}, EN, ...parts);
  }
  texts = next;
  current = lang;
  return lang;
}

/** Fills the page's marked texts in the current language. */
export function translatePage(root = document) {
  root.documentElement.lang = current;
  for (const el of root.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  for (const el of root.querySelectorAll('[data-i18n-html]')) el.innerHTML = t(el.dataset.i18nHtml);
  for (const el of root.querySelectorAll('[data-i18n-attr]')) {
    for (const pair of el.dataset.i18nAttr.split(/\s+/)) {
      const [attr, key] = pair.split(':');
      el.setAttribute(attr, t(key));
    }
  }
}
