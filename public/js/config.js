// Runtime configuration: config.json next to index.html. The container writes it from the
// STUDBENCH_* environment variables at start; without it every key has its default.

export const DEFAULTS = Object.freeze({
  // 'home' (default): the container keeps data for the household; 'service' (#111, ADR 0006): a public,
  // stateless deployment: no server storage, no shared folder, no Studstash link, no kids PIN, no library download
  mode: 'home',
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
  // kids mode's palette (#98) leaves out stickers, printed variants, very large plates and other systems;
  // true offers every part of the library
  kidsAllParts: false,
  // the part pictures drawn in the background while the page is idle (#154): "kids" (in kids mode),
  // "always" or "off"
  pictureWarmup: 'kids',
  // AI support (#147): `liveReload` shows changes to the open model made elsewhere (an AI through the MCP
  // server, tools/studbench-mcp.js) by themselves, checking every `pollSeconds`; all AI features are for
  // grown-ups, so kids profiles get them only with `kids` (a browser may change it with the PIN).
  // `chat` (#148): the container can reach the AI chat of the MCP server ("Design with AI"); the
  // container sets it from `chat.server`, the page never gets the chat's settings or key
  ai: Object.freeze({ liveReload: false, kids: false, pollSeconds: 3, chat: false }),
});
export const WARMUP = Object.freeze(['kids', 'always', 'off']);

/** The `ai` section with every key checked; wrong ones keep the default and add a warning. */
function parseAi(value, warnings) {
  const ai = { ...DEFAULTS.ai };
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    warnings.push('config.json: "ai" must be an object; using the defaults');
    return ai;
  }
  for (const [key, v] of Object.entries(value)) {
    if (!(key in DEFAULTS.ai)) warnings.push(`config.json: unknown key "ai.${key}" ignored`);
    else if (key === 'pollSeconds' ? !(Number.isFinite(v) && v >= 1 && v <= 300) : typeof v !== 'boolean') {
      warnings.push(`config.json: "ai.${key}" must be ${key === 'pollSeconds' ? 'a number from 1 to 300' : 'true or false'}; using the default`);
    } else ai[key] = v;
  }
  return ai;
}

export const SERVICE = 'service';

/**
 * Merges a parsed config.json over the defaults. Unknown keys and values of the wrong type
 * are dropped with a warning in `warnings`, so a typo never breaks the page.
 */
export function parseConfig(raw) {
  const config = { ...DEFAULTS, kids: { ...DEFAULTS.kids }, ai: { ...DEFAULTS.ai } };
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
    } else if (key === 'ai') {
      config.ai = parseAi(value, warnings);
    } else if (key === 'mode') {
      if (value === 'home' || value === 'service') config.mode = value;
      else warnings.push('config.json: "mode" must be "home" or "service"; using "home"');
    } else if (key === 'pictureWarmup') {
      if (WARMUP.includes(value)) config.pictureWarmup = value;
      else warnings.push('config.json: "pictureWarmup" must be "kids", "always" or "off"; using "kids"');
    } else if (typeof value !== typeof DEFAULTS[key]) {
      warnings.push(`config.json: "${key}" must be a ${typeof DEFAULTS[key]}; using the default`);
    } else {
      config[key] = value;
    }
  }
  if (config.mode === SERVICE) {
    // nothing here needs or may use the server: everything stays in the browser
    config.sharedModels = false;
    config.studstashUrl = '';
    config.kids = { pin: '' };
    config.ai = { ...config.ai, liveReload: false, chat: false };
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
