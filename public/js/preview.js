// Picture previews of parts (#154), drawn from the parts library with one small shared renderer.
//
// - Visible first: the palette asks for the pictures of the tiles near the view (IntersectionObserver)
//   with an AbortSignal; the newest request is drawn first, and a request whose tiles all scrolled away
//   before its turn is dropped.
// - Kept: every drawn picture goes to IndexedDB (part-cache.js) per library version, so a group is drawn
//   once per library update; a second visit draws nothing.
// - One render per part: a part is drawn once in a light neutral colour and tinted per colour (canvas
//   multiply). Parts with fixed or printed colours, and transparent, metallic or very dark colours, get
//   their own render.
// - Time slices: a few parts load at once (their files come over the network), the drawing itself runs
//   one part per task, so scrolling stays smooth. A worker with an OffscreenCanvas would need the whole
//   library loader in the worker; the slices are enough for 112 px pictures.
// - Warm-up: warm() queues parts in the background; they are drawn only while the page is idle.
// - Input first (#233): while a finger is down (`paused`) nothing new is loaded or drawn until resume(),
//   and each job yields before its work, so a press and its moves are never stuck behind pictures.
import { openPictureCache } from './part-cache.js';

export const SIZE = 112; // twice the size of a tile's picture
export const NEUTRAL = 15; // White: the colour a part is drawn in before it is tinted
const LOADING = 3; // parts loaded at the same time
const DARK = 0.03; // below this luminance (black, near-black) the tint loses the edges: such colours get their own render

const aborted = () => Object.assign(new Error('The picture is no longer needed'), { name: 'AbortError' });
const nextTask = () => globalThis.scheduler?.yield?.() ?? new Promise((done) => setTimeout(done, 0));

/** The relative luminance (0 to 1, linear light) of an sRGB colour '#rrggbb'. */
export function luminance(hex) {
  const n = Number.parseInt(hex.slice(1), 16);
  const lin = (c) => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
}

/** The colour '#rrggbb' a neutral picture is tinted with, or null when the colour needs its own render. */
export function tintOf(material) {
  if (!material || material.transparent || material.metalness > 0.1) return null;
  if (material.emissive?.getHex?.()) return null; // glowing colours
  const hex = `#${material.color.getHexString()}`;
  return luminance(hex) < DARK ? null : hex;
}

/** Whether a part drawn in `colour` has faces in other colours (fixed colours, prints). */
export function hasFixedColours(group, colour = NEUTRAL) {
  let fixed = false;
  group.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of [o.material].flat()) if (m?.userData?.code !== undefined && String(m.userData.code) !== String(colour)) fixed = true;
  });
  return fixed;
}

/**
 * The previewer. `options.busy()` says the user is building, which pauses the warm-up; `options.idb` is the
 * IndexedDB factory (tests). `stats` counts what was drawn, tinted and taken from the cache.
 */
export function createPreviewer(THREE, getLibrary, { busy = () => false, paused = () => false, idb = globalThis.indexedDB } = {}) {
  let renderer = null;
  let tintCanvas = null;
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8d8d8d, 2.4));
  const sun = new THREE.DirectionalLight(0xffffff, 2.2);
  sun.position.set(300, 800, 400);
  scene.add(sun);
  const camera = new THREE.PerspectiveCamera(30, 1, 1, 5000);
  const stats = { renders: 0, tints: 0, hits: 0, dropped: 0, warm: 0, log: [] };

  let library = null; // the library the state below belongs to
  let store = null; // Promise of its picture cache
  let done = new Map(); // "colour part" -> data URL
  let neutrals = new Map(); // part -> { url, fixed }
  let jobs = new Map(); // "colour part" -> the render queued or under way
  let urgent = []; // newest last
  let background = [];
  let running = 0;
  let wake = 0;

  function draw(group) {
    renderer ??= new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(SIZE, SIZE, false);
    const root = new THREE.Group();
    root.rotation.x = Math.PI; // LDraw's -Y is up
    root.add(group);
    scene.add(root);
    const box = new THREE.Box3().setFromObject(root);
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    const distance = (sphere.radius / Math.sin((camera.fov * Math.PI) / 360)) * 1.05;
    camera.position.copy(sphere.center).add(new THREE.Vector3(0.75, 0.6, 0.9).normalize().multiplyScalar(distance));
    camera.lookAt(sphere.center);
    renderer.render(scene, camera);
    const url = renderer.domElement.toDataURL('image/png');
    scene.remove(root);
    return url;
  }

  async function tint(url, hex) {
    const img = new Image();
    img.src = url;
    await img.decode();
    tintCanvas ??= Object.assign(document.createElement('canvas'), { width: SIZE, height: SIZE });
    const ctx = tintCanvas.getContext('2d');
    ctx.globalCompositeOperation = 'copy';
    ctx.drawImage(img, 0, 0, SIZE, SIZE);
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = hex;
    ctx.fillRect(0, 0, SIZE, SIZE);
    ctx.globalCompositeOperation = 'destination-in'; // the part's outline and transparency again
    ctx.drawImage(img, 0, 0, SIZE, SIZE);
    ctx.globalCompositeOperation = 'source-over';
    stats.tints += 1;
    return tintCanvas.toDataURL('image/png');
  }

  /** The state of the library shown now; a different library starts from nothing. */
  function current() {
    const now = getLibrary();
    if (now !== library) {
      for (const job of [...urgent, ...background]) job.reject(aborted());
      library = now;
      store = now ? openPictureCache(now.version ?? null, now.version == null ? null : idb) : null;
      done = new Map();
      neutrals = new Map();
      jobs = new Map();
      urgent = [];
      background = [];
    }
    return library;
  }

  let resumes = [];
  /** Resolves when the finger that paused the drawing is up (resume()). */
  const waitResume = () => new Promise((done) => { resumes.push(done); });

  const unwanted = (job) => job.signals !== null && [...job.signals].every((s) => s.aborted);

  function take() {
    while (urgent.length) {
      const job = urgent.pop();
      if (!unwanted(job)) return job;
      stats.dropped += 1;
      jobs.delete(job.key);
      job.reject(aborted());
    }
    if (!background.length || running) return null;
    if (busy()) { // the warm-up waits while the user builds
      clearTimeout(wake);
      wake = setTimeout(pump, 1000);
      return null;
    }
    return background.shift();
  }

  function pump() {
    if (paused()) return; // a finger is down (#233): nothing new starts until resume()
    while (running < LOADING) {
      const job = take();
      if (!job) return;
      running += 1;
      job.run().finally(() => {
        running -= 1;
        pump();
      });
    }
  }

  /** Queues the render of a part in a colour: { url, fixed }. */
  function render(part, colour, signal, low) {
    const key = `${colour} ${part}`;
    let job = jobs.get(key);
    if (!job) {
      const lib = library;
      const queued = jobs;
      let resolve;
      let reject;
      const promise = new Promise((a, b) => { resolve = a; reject = b; });
      job = { key, low, signals: new Set(), promise, resolve, reject };
      job.run = async () => {
        try {
          await nextTask(); // a press waiting in the queue goes first (#233)
          if (paused()) await waitResume();
          const group = await lib.loadPart(part, colour);
          await nextTask(); // one drawing per task: the page can scroll in between
          if (paused()) await waitResume();
          if (lib !== library) throw aborted();
          const url = draw(group);
          const fixed = colour === NEUTRAL && hasFixedColours(group);
          stats.renders += 1;
          stats.log.push(key);
          (await store).put(colour === NEUTRAL ? `${fixed ? 'f' : 'n'} ${part}` : key, url);
          resolve({ url, fixed });
        } catch (err) {
          reject(err);
        } finally {
          queued.delete(key);
        }
      };
      jobs.set(key, job);
      (low ? background : urgent).push(job);
    } else if (!low && job.low) { // the warm-up's part is wanted now
      job.low = false;
      background = background.filter((j) => j !== job);
      urgent.push(job);
    }
    if (!low) {
      if (signal && job.signals) job.signals.add(signal);
      else job.signals = null; // asked for without a way to cancel: always drawn
    }
    pump();
    return job.promise;
  }

  /** The neutral picture of a part: { url, fixed }, from memory, the cache or a render. */
  async function neutral(part, signal, low) {
    if (neutrals.has(part)) return neutrals.get(part);
    const lib = library;
    const cache = await store;
    for (const [mark, fixed] of [['n', false], ['f', true]]) {
      const url = cache.has(`${mark} ${part}`) ? await cache.get(`${mark} ${part}`) : null;
      if (url) {
        stats.hits += 1;
        if (lib === library) neutrals.set(part, { url, fixed });
        return { url, fixed };
      }
    }
    const made = await render(part, NEUTRAL, signal, low);
    if (lib === library) neutrals.set(part, made);
    return made;
  }

  async function make(part, colour, signal) {
    const hex = tintOf(library.loader?.getMaterial?.(String(colour)));
    if (hex) {
      const { url, fixed } = await neutral(part, signal, false);
      if (!fixed) return tint(url, hex);
    }
    const key = `${colour} ${part}`;
    const cache = await store;
    const kept = cache.has(key) ? await cache.get(key) : null;
    if (kept) {
      stats.hits += 1;
      return kept;
    }
    return (await render(part, colour, signal, false)).url;
  }

  return {
    stats,
    /**
     * A data URL of the part in the colour; rejects when the part cannot be loaded, or with an AbortError
     * when `signal` was aborted before its turn came.
     */
    async preview(part, colour, { signal } = {}) {
      const lib = current();
      if (!lib) throw new Error('No parts library');
      const key = `${colour} ${part}`;
      if (done.has(key)) return done.get(key);
      if (signal?.aborted) throw aborted();
      const url = await make(part, colour, signal);
      if (lib === library) done.set(key, url);
      return url;
    },
    /** Draws the neutral pictures of these parts in the background, while the page is idle. */
    warm(parts) {
      if (!current()) return;
      for (const part of parts) {
        neutral(part, null, true).then(() => { stats.warm += 1; }, () => {});
      }
    },
    /** Whether work is queued or under way (the warm-up included). */
    get busy() { return running > 0 || urgent.length > 0 || background.length > 0; },
    /** Goes on drawing after a pause (the finger is up, #233). */
    resume() {
      const waiting = resumes;
      resumes = [];
      for (const done of waiting) done();
      pump();
    },
    /** Writes the kept pictures now (tests wait for it). */
    async flush() { return store && (await store).flush(); },
    /** Forget everything (a different parts library). */
    reset() {
      library = Symbol('reset'); // the next call starts again from the library shown then
      current();
    },
  };
}
