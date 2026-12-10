// Home or public service (#111, ADR 0006): parts of the page that only make sense in one mode carry
// data-only="home" or data-only="service"; the other mode hides them. `data-mode` on the page lets
// tests and styles see the mode.
import { SERVICE } from './config.js';

export const isService = (config) => config?.mode === SERVICE;

/** Shows what belongs to this mode and hides the rest. */
export function applyMode(config, doc = document) {
  const mode = isService(config) ? SERVICE : 'home';
  doc.documentElement.dataset.mode = mode;
  for (const el of doc.querySelectorAll('[data-only]')) el.hidden = el.dataset.only !== mode;
  // links to the library's own licence texts (About, #149) follow the place the library is served from
  const base = config?.ldrawLibraryUrl ?? 'ldraw/';
  for (const a of doc.querySelectorAll('a[href^="ldraw/"]')) a.setAttribute('href', base + a.getAttribute('href').slice('ldraw/'.length));
  return mode;
}
