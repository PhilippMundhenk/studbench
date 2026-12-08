// The LDraw parts library, from one of two sources: served by the container (`ldraw/`, filled by
// the download button) or a complete.zip the user opened, kept in the browser. Parts are looked up
// the way LDrawLoader does (parts/, p/, models/, then lower case) and parsed by LDrawLoader.
import { readZipIndex, readText } from './zip.js';

export const LIBRARY = Object.freeze({
  name: 'LDraw parts library',
  home: 'https://library.ldraw.org/',
  download: 'https://library.ldraw.org/library/updates/complete.zip',
  licence: 'CC BY 4.0',
  licenceUrl: 'https://creativecommons.org/licenses/by/4.0/',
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
      throw new LibraryError(`The parts library answered ${res.status} for ${path}. Reload the page; if it stays, check the server.`);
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
    throw new LibraryError('This ZIP file is not the LDraw parts library. Open complete.zip from library.ldraw.org.');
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

/** The text of a part or primitive, or a LibraryError that says what to do. */
export async function resolvePart(source, fileName) {
  for (const path of candidates(fileName)) {
    const text = await source.read(path);
    if (text !== null) return text;
  }
  throw new LibraryError(`Part ${fileName} is not in the parts library. Get a newer parts library from the menu.`);
}

/**
 * An LDrawLoader that reads from `source`, with the library's colours, and a cache of parts.
 * `three` holds the vendored LDrawLoader and LDrawConditionalLineMaterial classes.
 */
export async function createPartLoader(source, three, { onFile = () => {} } = {}) {
  const config = await source.read('LDConfig.ldr');
  if (config === null) throw new LibraryError('The parts library has no LDConfig.ldr. Get the parts library again from the menu.');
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
    const text = await resolvePart(source, fileName);
    files += 1;
    onFile(fileName, files);
    return text;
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
    loadPart,
    get files() { return files; },
  };
}
