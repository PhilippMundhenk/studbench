// Offline use and updates (#42): registers the service worker (sw.js), asks it to keep every file
// this page loaded, offers a new version with a Reload button, and says when the browser is offline.

/** Calls onReady(worker) when a new version has been installed and waits (an old one is running). */
export function watchUpdate(registration, hasController, onReady) {
  const follow = (worker) => worker.addEventListener('statechange', () => {
    if (worker.state === 'installed' && hasController()) onReady(worker);
  });
  if (registration.waiting && hasController()) onReady(registration.waiting);
  if (registration.installing) follow(registration.installing);
  registration.addEventListener('updatefound', () => follow(registration.installing));
}

/** The files of this page worth keeping offline: the same-origin resources it loaded. */
export function loadedUrls(entries, origin) {
  return [...new Set(entries.map((e) => e.name).filter((name) => name.startsWith(`${origin}/`)))];
}

export function initPwa(app, ui, nav = navigator, win = window) {
  const pwa = {
    worker: null,
    /** Shows the update notice for a waiting worker. */
    offer(worker) {
      pwa.worker = worker;
      ui.banner.hidden = false;
    },
  };
  let reloading = false;
  ui.reload.addEventListener('click', () => {
    ui.reload.disabled = true;
    pwa.worker?.postMessage({ type: 'skip-waiting' });
  });
  const showOffline = () => { ui.offline.hidden = nav.onLine !== false; };
  // over plain http (not a secure context) browsers allow no service worker and no installing: say so in
  // the menu instead of failing silently (#101)
  if (ui.httpNote) ui.httpNote.hidden = win.isSecureContext !== false;
  win.addEventListener('online', showOffline);
  win.addEventListener('offline', showOffline);
  showOffline();

  if ('serviceWorker' in nav) {
    nav.serviceWorker.addEventListener('controllerchange', () => {
      if (reloading || !pwa.worker) return;
      reloading = true;
      win.location.reload();
    });
    nav.serviceWorker.register('sw.js').then(async (registration) => {
      watchUpdate(registration, () => !!nav.serviceWorker.controller, (worker) => pwa.offer(worker));
      const ready = await nav.serviceWorker.ready;
      ready.active?.postMessage({ type: 'cache-urls', urls: loadedUrls(win.performance.getEntriesByType('resource'), win.location.origin) });
    }).catch(() => {
      // no service worker here (private mode, blocked): the app works online as before
    });
  }
  return pwa;
}
