// The LDraw parts library, from one of two sources: served by the container (`ldraw/`, filled by
// the download button) or a complete.zip the user opened, kept in the browser. Parts are looked up
// the way LDrawLoader does (parts/, p/, models/, then lower case) and parsed by LDrawLoader.
import { readZipIndex, readText } from './zip.js';
import { t } from './i18n.js';

export const LIBRARY = Object.freeze({
  name: 'LDraw parts library',
  home: 'https://library.ldraw.org/',
  download: 'https://library.ldraw.org/library/updates/complete.zip',
  // each part file names its licence in its `0 !LICENSE` line: both, or CC BY 4.0 alone (CAreadme.txt, #149)
  licence: 'CC BY 2.0 and CC BY 4.0',
  licences: Object.freeze([
    Object.freeze({ name: 'CC BY 2.0', url: 'https://creativecommons.org/licenses/by/2.0/' }),
    Object.freeze({ name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' }),
  ]),
  readme: 'https://library.ldraw.org/library/official/CAreadme.txt',
  // the licence texts in the library's folder; a server that hands out the library hands these out too
  texts: Object.freeze(['CAreadme.txt', 'CAlicense.txt', 'CAlicense4.txt']),
  size: 'about 140 MB',
});

export class LibraryError extends Error {}

/** The library served over HTTP, e.g. the container's `ldraw/` (the data folder). */
export function serverSource(baseUrl, fetchFn = (...args) => globalThis.fetch(...args)) {
  const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  return {
    kind: 'server',
    /** What identifies this copy of the library: LDConfig.ldr's ETag or date (the folder is swapped on update). */
    async tag() {
      const res = await fetchFn(`${base}LDConfig.ldr`, { method: 'HEAD' });
      return res.headers.get('etag') ?? res.headers.get('last-modified') ?? '';
    },
    async read(path) {
      const res = await fetchFn(base + path);
      if (res.ok) return res.text();
      if (res.status === 404) return null;
      throw new LibraryError(t('library.answered', { status: res.status, path }));
    },
  };
}

/**
 * The library inside a complete.zip (a Blob). Names are matched without the leading `ldraw/`
 * and without regard to case, as on Windows, where the library comes from.
 */
export async function zipSource(blob) {
  const index = await readZipIndex(blob);
  const files = new Map();
  for (const [name, entry] of index) files.set(name.toLowerCase().replace(/^ldraw\//, ''), entry);
  const parts = [...files.keys()].filter((name) => /^parts\/[^/]+\.dat$/.test(name)).length;
  if (!files.has('ldconfig.ldr') || parts === 0) {
    throw new LibraryError(t('library.not_zip'));
  }
  return {
    kind: 'zip',
    parts,
    /** The part files (parts/*.dat, not sub-parts), as read() takes them. */
    list() {
      return [...files.keys()].filter((name) => /^parts\/[^/]+\.dat$/.test(name));
    },
    async read(path) {
      const entry = files.get(path.toLowerCase());
      return entry ? readText(blob, entry) : null;
    },
  };
}

/** The places a sub-file is looked for, in LDrawLoader's order. */
export function candidates(fileName) {
  const name = fileName.replace(/\\/g, '/');
  const lower = name.toLowerCase();
  const all = [name, lower].flatMap((n) => [`parts/${n}`, `p/${n}`, `models/${n}`, n]);
  return [...new Set(all)];
}

/** Where a part or primitive was found and its text: { path, text }, or a LibraryError that says what to do. */
export async function findPart(source, fileName) {
  for (const path of candidates(fileName)) {
    const text = await source.read(path);
    if (text !== null) return { path, text };
  }
  throw new LibraryError(t('library.part_missing', { file: fileName }));
}

/** The text of a part or primitive, or a LibraryError that says what to do. */
export const resolvePart = async (source, fileName) => (await findPart(source, fileName)).text;

/**
 * LDrawLoader draws a file as a part (one mesh, cached) or merges it as a primitive only when a
 * `0 !LDRAW_ORG` line in its header says so. A hand-made library (ours for tests and demos, #149) does not
 * claim to be LDraw.org's and has no such line; then the folder says what a file is, as in the library's
 * layout: parts/ parts, parts/s/ sub-parts, p/ primitives. The line is added to the text the loader gets,
 * as an unofficial file, and never written anywhere.
 */
export function typedByFolder(path, text) {
  if (/^0\s+!LDRAW_ORG\s/im.test(text)) return text;
  const folder = path.replace(/\\/g, '/').toLowerCase();
  let type = '';
  if (folder.startsWith('parts/s/')) type = 'Subpart';
  else if (folder.startsWith('parts/')) type = 'Unofficial_Part';
  else if (folder.startsWith('p/')) type = 'Unofficial_Primitive';
  if (!type) return text;
  const end = text.search(/\r\n|\r|\n/);
  const first = end < 0 ? text : text.slice(0, end);
  return `${first}\n0 !LDRAW_ORG ${type}${end < 0 ? '\n' : text.slice(end)}`;
}

/**
 * An LDrawLoader that reads from `source`, with the library's colours, and a cache of parts.
 * `three` holds the vendored LDrawLoader and LDrawConditionalLineMaterial classes. `version` names this
 * copy of the library (the key of the kept pictures, #154).
 */
export async function createPartLoader(source, three, { onFile = () => {}, version = null } = {}) {
  const config = await source.read('LDConfig.ldr');
  if (config === null) throw new LibraryError(t('library.no_config'));
  const loader = new three.LDrawLoader();
  loader.setConditionalLineMaterial(three.LDrawConditionalLineMaterial);
  const url = URL.createObjectURL(new Blob([config], { type: 'text/plain' }));
  try {
    await loader.preloadMaterials(url);
  } finally {
    URL.revokeObjectURL(url);
  }
  let files = 0;
  // every sub-file LDrawLoader needs comes from the source instead of its own URL search
  loader.partsCache.parseCache.fetchData = async (fileName) => {
    const { path, text } = await findPart(source, fileName);
    files += 1;
    onFile(fileName, files);
    return typedByFolder(path, text);
  };

  const cache = new Map();
  /** A three.js group of the part in an LDraw colour code (16 = main colour). */
  async function loadPart(fileName, colour = 16) {
    const key = `${colour} ${fileName.toLowerCase()}`;
    if (!cache.has(key)) {
      const promise = new Promise((done, fail) => {
        loader.parse(`1 ${colour} 0 0 0 1 0 0 0 1 0 0 0 1 ${fileName}\n`, done, fail);
      });
      cache.set(key, promise);
      promise.catch(() => cache.delete(key)); // a failed part may be there after an update
    }
    return (await cache.get(key)).clone();
  }

  return {
    source,
    loader,
    version,
    loadPart,
    get files() { return files; },
  };
}
