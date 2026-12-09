import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { initPwa, loadedUrls, watchUpdate } from '../../public/js/pwa.js';

const root = resolve(import.meta.dirname, '../..');

function target() {
  const listeners = {};
  return {
    listeners,
    addEventListener: (type, fn) => { (listeners[type] ??= []).push(fn); },
    fire: (type) => (listeners[type] ?? []).forEach((fn) => fn()),
  };
}

test('the service worker has the version of the package, so a release changes it', () => {
  const sw = readFileSync(resolve(root, 'public/sw.js'), 'utf8');
  const { version } = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
  assert.match(sw, new RegExp(`const VERSION = '${version.replaceAll('.', '\\.')}';`));
});

test('a new worker is offered when it is installed while an old one runs', () => {
  const offered = [];
  const worker = Object.assign(target(), { state: 'installing' });
  const registration = Object.assign(target(), { installing: null, waiting: null });
  watchUpdate(registration, () => true, (w) => offered.push(w));
  registration.installing = worker;
  registration.fire('updatefound');
  worker.state = 'activating';
  worker.fire('statechange');
  assert.equal(offered.length, 0);
  worker.state = 'installed';
  worker.fire('statechange');
  assert.deepEqual(offered, [worker]);
});

test('the first install is not an update, and a worker that already waits is offered', () => {
  const offered = [];
  const first = Object.assign(target(), { state: 'installed' });
  const fresh = Object.assign(target(), { installing: first, waiting: null });
  watchUpdate(fresh, () => false, (w) => offered.push(w));
  first.fire('statechange');
  assert.deepEqual(offered, []);
  const waiting = {};
  watchUpdate(Object.assign(target(), { installing: null, waiting }), () => true, (w) => offered.push(w));
  assert.deepEqual(offered, [waiting]);
  watchUpdate(Object.assign(target(), { installing: null, waiting }), () => false, (w) => offered.push(w));
  assert.equal(offered.length, 1);
});

test('only resources of this origin are kept', () => {
  const entries = [{ name: 'http://x/js/a.js' }, { name: 'http://x/js/a.js' }, { name: 'http://other/b.js' }, { name: 'http://xx/c.js' }];
  assert.deepEqual(loadedUrls(entries, 'http://x'), ['http://x/js/a.js']);
});

function fakes({ online = true, worker = true } = {}) {
  const ui = { banner: { hidden: true }, offline: { hidden: true }, reload: Object.assign(target(), { disabled: false }) };
  const win = Object.assign(target(), { location: Object.assign({ origin: 'http://x' }, { reload() { win.reloaded = (win.reloaded ?? 0) + 1; } }), performance: { getEntriesByType: () => [{ name: 'http://x/js/main.js' }] } });
  const posted = [];
  const active = { postMessage: (m) => posted.push(m) };
  const registration = Object.assign(target(), { installing: null, waiting: null });
  const sw = Object.assign(target(), { controller: {}, register: async () => registration, ready: Promise.resolve({ active }) });
  const nav = { onLine: online, ...(worker ? { serviceWorker: sw } : {}) };
  return { ui, win, nav, sw, registration, posted };
}

test('the page registers the worker, hands it its files and offers an update that reloads once', async () => {
  const f = fakes();
  const pwa = initPwa({}, f.ui, f.nav, f.win);
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(f.posted, [{ type: 'cache-urls', urls: ['http://x/js/main.js'] }]);
  assert.equal(f.ui.banner.hidden, true);
  const waiting = { postMessage: (m) => f.posted.push(m) };
  pwa.offer(waiting);
  assert.equal(f.ui.banner.hidden, false);
  f.ui.reload.fire('click');
  assert.equal(f.ui.reload.disabled, true);
  assert.deepEqual(f.posted.at(-1), { type: 'skip-waiting' });
  f.sw.fire('controllerchange');
  f.sw.fire('controllerchange');
  assert.equal(f.win.reloaded, 1);
});

test('a controller change without an update does not reload; Reload without a worker does nothing', () => {
  const f = fakes();
  initPwa({}, f.ui, f.nav, f.win);
  f.sw.fire('controllerchange');
  assert.equal(f.win.reloaded, undefined);
  f.ui.reload.fire('click');
  assert.equal(f.ui.reload.disabled, true);
});

test('the offline notice follows the connection', () => {
  const f = fakes({ online: false });
  initPwa({}, f.ui, f.nav, f.win);
  assert.equal(f.ui.offline.hidden, false);
  f.nav.onLine = true;
  f.win.fire('online');
  assert.equal(f.ui.offline.hidden, true);
  f.nav.onLine = false;
  f.win.fire('offline');
  assert.equal(f.ui.offline.hidden, false);
});

test('over plain http the menu says that offline use and installing need https (#101)', () => {
  const plain = fakes();
  plain.ui.httpNote = { hidden: true };
  plain.win.isSecureContext = false;
  initPwa({}, plain.ui, plain.nav, plain.win);
  assert.equal(plain.ui.httpNote.hidden, false);
  const secure = fakes();
  secure.ui.httpNote = { hidden: false };
  secure.win.isSecureContext = true;
  initPwa({}, secure.ui, secure.nav, secure.win);
  assert.equal(secure.ui.httpNote.hidden, true);
});

test('without service worker support or when registering fails, the app just works online', async () => {
  const none = fakes({ worker: false });
  assert.ok(initPwa({}, none.ui, none.nav, none.win));
  const f = fakes();
  f.sw.register = async () => { throw new Error('blocked'); };
  initPwa({}, f.ui, f.nav, f.win);
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(f.posted, []);
});
