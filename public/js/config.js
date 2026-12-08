// Runtime configuration: config.json next to index.html. The container writes it from the
// STUDBENCH_* environment variables at start; without it every key has its default.

export const DEFAULTS = Object.freeze({
  // where the unpacked LDraw parts library is served (relative to the page)
  ldrawLibraryUrl: 'ldraw/',
  // address of a Studstash installation; shown as a link in the bar when set
  studstashUrl: '',
  // keep models and profiles in the container's data folder, shared by every device (ADR 0004);
  // a plain static host has no such folder: the page notices and keeps everything in the browser
  sharedModels: true,
  // kids mode (#83): `pin` is a secret kept on the server; the page gets "set" or empty, never the PIN
  kids: Object.freeze({ pin: '' }),
  // the baseplate of new models (#96): "32x32" (width x depth in studs, even, 8 to 64) or "none"
  baseplate: '32x32',
  // its LDraw colour code (71 Light Bluish Grey)
  baseplateColour: 71,
});

/**
 * Merges a parsed config.json over the defaults. Unknown keys and values of the wrong type
 * are dropped with a warning in `warnings`, so a typo never breaks the page.
 */
export function parseConfig(raw) {
  const config = { ...DEFAULTS, kids: { ...DEFAULTS.kids } };
  const warnings = [];
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    if (raw !== undefined) warnings.push('config.json is not an object; using the defaults');
    return { config, warnings };
  }
  for (const [key, value] of Object.entries(raw)) {
    if (!(key in DEFAULTS)) {
      warnings.push(`config.json: unknown key "${key}" ignored`);
    } else if (key === 'kids') {
      if (value !== null && typeof value === 'object' && !Array.isArray(value) && (value.pin === undefined || typeof value.pin === 'string')) {
        config.kids = { pin: value.pin ?? '' };
      } else {
        warnings.push('config.json: "kids" must be an object with a text "pin"; using the default');
      }
    } else if (typeof value !== typeof DEFAULTS[key]) {
      warnings.push(`config.json: "${key}" must be a ${typeof DEFAULTS[key]}; using the default`);
    } else {
      config[key] = value;
    }
  }
  return { config, warnings };
}

/** Only http(s) links, so a config value can never become a javascript: link. */
export function safeUrl(value) {
  if (!value) return '';
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : '';
  } catch {
    return '';
  }
}

/** Fetches and parses config.json; a missing or broken file means the defaults. */
export async function loadConfig(fetchFn = globalThis.fetch, url = 'config.json') {
  let raw;
  try {
    const res = await fetchFn(url, { cache: 'no-store' });
    if (!res.ok) return parseConfig(undefined);
    raw = await res.json();
  } catch (err) {
    return { config: { ...DEFAULTS }, warnings: [`config.json could not be read (${err.message}); using the defaults`] };
  }
  return parseConfig(raw);
}
