// Studbench service worker (#42): the app works offline after one visit.
// - The app shell (page, scripts, styles, icons) is network first: online you always get the newest
//   files, offline the copy from the last visit. The page asks this worker to keep every file it
//   loaded (message "cache-urls"), so no list of files has to be maintained here.
// - Parts of the LDraw library that were drawn once are kept too (network first), so models open offline.
// - /api/, /config.json and /health are never cached.
// - A new version waits until the page says "skip-waiting" (the update notice's Reload button).
// Keep VERSION equal to package.json's version (a unit test checks it).
const VERSION = '0.1.0';
const SHELL = `studbench-shell-${VERSION}`;
const PARTS = 'studbench-parts-v1';
const CORE = ['./', 'index.html', 'manifest.webmanifest', 'css/app.css', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'data/id-map.json'];
const NEVER = /^\/(api\/|config\.json$|health$)/;
const TIMEOUT_MS = 4000;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL).then((cache) => cache.addAll(CORE)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('studbench-shell-') && key !== SHELL) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  const { type, urls } = event.data ?? {};
  if (type === 'skip-waiting') self.skipWaiting();
  if (type === 'cache-urls' && Array.isArray(urls)) {
    event.waitUntil(caches.open(SHELL).then((cache) => Promise.all(urls.filter((u) => typeof u === 'string' && sameShellUrl(u)).map((u) => cache.add(u).catch(() => {})))));
  }
});

function sameShellUrl(href) {
  const url = new URL(href, self.location.href);
  return url.origin === self.location.origin && !NEVER.test(url.pathname) && !url.pathname.startsWith('/ldraw/');
}

async function networkFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  try {
    const response = await Promise.race([
      fetch(request),
      new Promise((_, reject) => setTimeout(() => reject(new Error('slow')), TIMEOUT_MS)),
    ]);
    if (response.ok && response.type === 'basic') cache.put(request, response.clone());
    return response;
  } catch (err) {
    const kept = await cache.match(request, { ignoreSearch: true })
      ?? (request.mode === 'navigate' ? await cache.match('index.html') : undefined);
    if (kept) return kept;
    throw err;
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || NEVER.test(url.pathname)) return;
  event.respondWith(networkFirst(request, url.pathname.startsWith('/ldraw/') ? PARTS : SHELL));
});
