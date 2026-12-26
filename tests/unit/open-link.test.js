import { test } from 'node:test';
import assert from 'node:assert/strict';
import { currentConfig, fetchModel, fileNameOf, initOpenLink, openRequest, withoutOpen } from '../../public/js/open-link.js';

const PAGE = 'http://studbench.lan:8080/';
const STUDSTASH = 'http://studstash.lan:8081/';
const FILE = 'http://studstash.lan:8081/model-api.php?action=file&id=lego%2F6080&n=1';
const home = { mode: 'home', studstashUrl: STUDSTASH };
const link = (file, page = PAGE) => `${page}?open=${encodeURIComponent(file)}`;

test('no open in the address: nothing to do', () => {
  assert.equal(openRequest(PAGE, home), null);
  assert.equal(openRequest(`${PAGE}?x=1`, home), null);
});

test('home mode opens from the page itself and from the Studstash of the settings', () => {
  assert.deepEqual(openRequest(link(FILE), home), { url: FILE, host: 'studstash.lan:8081' });
  assert.deepEqual(openRequest(link('models/castle.mpd'), home), { url: `${PAGE}models/castle.mpd`, host: 'studbench.lan:8080' });
  assert.match(openRequest(link('http://elsewhere.example/x.mpd'), home).error, /only from its own address and from the Studstash in its settings \(studstash\.lan:8081\), not from elsewhere\.example/);
  assert.match(openRequest(link(FILE), { mode: 'home', studstashUrl: '' }).error, /only from its own address, not from studstash\.lan:8081\. If studstash\.lan:8081 is your Studstash/);
});

test('service mode opens only from its own address (#111)', () => {
  const service = { mode: 'service', studstashUrl: STUDSTASH };
  assert.match(openRequest(link(FILE), service).error, /This public Studbench opens models only from its own address, not from studstash\.lan:8081/);
  const https = 'https://studbench.example.org/';
  assert.deepEqual(openRequest(link('https://studbench.example.org/m/a.ldr', https), service), { url: 'https://studbench.example.org/m/a.ldr', host: 'studbench.example.org' });
});

test('wrong addresses get a plain-words message', () => {
  assert.match(openRequest(`${PAGE}?open=`, home).error, /names no model file/);
  assert.match(openRequest(`${PAGE}?open=%20`, home).error, /names no model file/);
  assert.match(openRequest(link('javascript:alert(1)'), home).error, /only from http or https addresses, not from javascript:alert\(1\)/);
  assert.match(openRequest(link('http://[bad'), home).error, /is not an address: http:\/\/\[bad/);
  assert.match(openRequest(link(`http://[bad${'x'.repeat(200)}`), home).error, /x…$/);
  // an https page cannot load from http
  const secure = { mode: 'home', studstashUrl: 'http://studbench.example.org:81/' };
  assert.match(openRequest(link('http://studbench.example.org:81/a.mpd', 'https://studbench.example.org/'), secure).error, /open over https/);
});

test('the file name: Content-Disposition when readable, else the address, else none', () => {
  const headers = (value) => ({ get: (name) => (name === 'Content-Disposition' ? value : null) });
  assert.equal(fileNameOf(headers('inline; filename="6080 King s Castle.mpd"'), FILE), '6080 King s Castle.mpd');
  assert.equal(fileNameOf(headers("attachment; filename*=UTF-8''Burg%20gro%C3%9F.ldr"), FILE), 'Burg groß.ldr');
  assert.equal(fileNameOf(headers('inline; filename="100%.mpd"'), FILE), '100%.mpd');
  assert.equal(fileNameOf(headers(null), 'http://x/models/My%20car.ldr'), 'My car.ldr');
  assert.equal(fileNameOf(undefined, FILE), '');
});

const answer = (status, body = '', headers = {}) => async () => ({
  ok: status >= 200 && status < 300, status, headers: { get: (n) => headers[n] ?? null },
  arrayBuffer: async () => new TextEncoder().encode(body).buffer,
});
const REQUEST = { url: FILE, host: 'studstash.lan:8081' };

test('fetching: the file, or a plain-words reason', async () => {
  const ok = await fetchModel(REQUEST, { fetchFn: answer(200, '0 FILE a.ldr\n', { 'Content-Disposition': 'inline; filename="a.mpd"' }) });
  assert.equal(new TextDecoder().decode(ok.bytes), '0 FILE a.ldr\n');
  assert.equal(ok.name, 'a.mpd');
  const reason = (fetchFn, max) => fetchModel(REQUEST, { fetchFn, max }).then(() => '', (err) => err.message);
  assert.match(await reason(async () => { throw new TypeError('Failed to fetch'); }), /could not be loaded from studstash\.lan:8081\. Check that it is running and that it allows this Studbench address/);
  assert.match(await reason(answer(403)), /refused to hand out the model/);
  assert.match(await reason(answer(404)), /has no such model/);
  assert.match(await reason(answer(500)), /HTTP 500/);
  assert.match(await reason(answer(200, 'x'.repeat(2000)), 1000), /larger than 0 MB/);
  assert.match(await reason(answer(200, '')), /empty file/);
});

test('the address bar loses open and keeps the rest', () => {
  assert.equal(withoutOpen(`${PAGE}?a=1&open=x#h`), '/?a=1#h');
  assert.equal(withoutOpen(`${PAGE}?open=x`), '/');
});

/** A page without a browser: the files module, the model and the question are fakes. */
function fakeApp({ library = true, size = 0, saved = false, answerYes = true, config = home } = {}) {
  const log = [];
  const listeners = {};
  const doc = {
    getElementById: () => ({ value: ' Tower ' }),
    addEventListener: (type, fn) => { listeners[type] = fn; },
  };
  const app = {
    config,
    library: library ? {} : null,
    editor: { model: { size } },
    ask: async (q) => { log.push(['ask', q.title, q.text]); return answerYes; },
    snapshot: async () => '',
    files: {
      say: (text, kind = 'info') => log.push(['say', text, kind]),
      report: (title, lines) => log.push(['report', title, lines]),
      restore: async () => { log.push(['restore']); },
      isSaved: () => saved,
      openText: async (text, name, options) => { log.push(['open', text, name, options]); return true; },
    },
  };
  const history = { state: null, replaceState: (state, title, url) => log.push(['address', url]) };
  return { app, doc, history, log, listeners };
}

test('the page opens the linked model and says where it comes from', async () => {
  const { app, doc, history, log } = fakeApp();
  const result = await initOpenLink(app, { href: link(FILE), history, doc, fetchFn: answer(200, '0 Castle\n', { 'Content-Disposition': 'inline; filename="Castle.mpd"' }) });
  assert.equal(result, 'opened');
  assert.deepEqual(log[0], ['address', '/']);
  assert.deepEqual(log[1], ['say', 'Loading the model from studstash.lan:8081…', 'info']);
  assert.deepEqual(log.at(-1), ['open', '0 Castle\n', 'Castle', { imported: true, asked: true, source: FILE }]);
  assert.equal(log.some((l) => l[0] === 'ask'), false); // an empty model: nothing to lose
  assert.equal(await initOpenLink(app, { href: PAGE, history, doc }), null);
});

test('unsaved work is only replaced after asking; no keeps it', async () => {
  const { app, doc, history, log } = fakeApp({ size: 3, answerYes: false });
  assert.equal(await initOpenLink(app, { href: link(FILE), history, doc, fetchFn: answer(200, '0 x\n'), decode: (b) => `decoded ${b.length}` }), 'kept');
  assert.deepEqual(log.find((l) => l[0] === 'ask'), ['ask', 'Open the model from the link?', '"Tower" is not kept in this browser as it is now and is replaced. Keep it first (menu) if you still need it.']);
  assert.deepEqual(log.at(-1), ['say', 'The model from the link was not opened; your model stays.', 'info']);
  const yes = fakeApp({ size: 3 });
  assert.equal(await initOpenLink(yes.app, { href: link(FILE), history: yes.history, doc: yes.doc, fetchFn: answer(200, '0 x\n'), decode: (b) => `decoded ${b.length}` }), 'opened');
  assert.equal(yes.log.at(-1)[1], 'decoded 4');
  assert.equal(yes.log.at(-1)[2], 'Model from Studstash');
  const saved = fakeApp({ size: 3, saved: true });
  assert.equal(await initOpenLink(saved.app, { href: link(FILE), history: saved.history, doc: saved.doc, fetchFn: answer(200, '0 x\n') }), 'opened');
  assert.equal(saved.log.some((l) => l[0] === 'ask'), false);
});

test('without a library the model waits for it', async () => {
  const { app, doc, history, log, listeners } = fakeApp({ library: false });
  const pending = initOpenLink(app, { href: link(FILE), history, doc, fetchFn: answer(200, '0 x\n') });
  while (!listeners['studbench-library']) await new Promise((r) => setTimeout(r, 1));
  assert.deepEqual(log.at(-1), ['say', 'The model from studstash.lan:8081 is loaded. It opens as soon as the parts library is there.', 'info']);
  app.library = {};
  listeners['studbench-library']();
  assert.equal(await pending, 'opened');
});

test('a refused address or a failed fetch ends in a message and a report', async () => {
  const { app, doc, history, log } = fakeApp();
  assert.equal(await initOpenLink(app, { href: link('ftp://x/y.mpd'), history, doc }), 'failed');
  assert.deepEqual(log.slice(1).map((l) => l[0]), ['restore', 'say', 'report']);
  assert.equal(log.at(-1)[1], 'The model could not be opened');
  const down = fakeApp({ library: false });
  assert.equal(await initOpenLink(down.app, { href: link(FILE), history: down.history, doc: down.doc, fetchFn: answer(404) }), 'failed');
  assert.equal(down.log.some((l) => l[0] === 'restore'), false); // no library yet: nothing is restored yet
  assert.match(down.log.at(-2)[1], /has no such model/);
  // the library comes: the kept model comes back with its own "Opened …", then the message is said again (#230)
  down.app.library = {};
  down.listeners['studbench-library']();
  while (down.log.at(-1)[0] !== 'say') await new Promise((r) => setTimeout(r, 1));
  assert.deepEqual(down.log.slice(-2).map((l) => l[0]), ['restore', 'say']);
  assert.match(down.log.at(-1)[1], /has no such model/);
  assert.equal(down.log.at(-1)[2], 'error');
  // a restore that fails still leaves the message
  const broken = fakeApp({ library: false });
  broken.app.files.restore = async () => { throw new Error('damaged'); };
  await initOpenLink(broken.app, { href: link('ftp://x/y.mpd'), history: broken.history, doc: broken.doc });
  broken.app.library = {};
  broken.listeners['studbench-library']();
  const said = () => broken.log.filter((l) => l[0] === 'say').length;
  while (said() < 2) await new Promise((r) => setTimeout(r, 1));
  assert.equal(broken.log.at(-1)[2], 'error');
});

test('the Studstash address saved in the page counts, not only the one of config.json (#185)', async () => {
  const saved = { mode: 'home', studstashUrl: '' };
  assert.deepEqual(await currentConfig(saved, async () => ({ url: STUDSTASH, locked: false, pin: false })), { mode: 'home', studstashUrl: STUDSTASH });
  assert.deepEqual(await currentConfig(home, async () => ({ url: '', locked: false, pin: false })), { mode: 'home', studstashUrl: '' }); // removed in the page
  assert.equal(await currentConfig(home, async () => null), home); // no such setting on the server
  const service = { mode: 'service', studstashUrl: '' };
  assert.equal(await currentConfig(service, async () => { throw new Error('not asked'); }), service);
  assert.equal(await currentConfig(home), home); // without a server (node): config.json's
  // the page opens from the saved address although config.json had none
  const { app, doc, history } = fakeApp({ config: saved });
  assert.equal(await initOpenLink(app, { href: link(FILE), history, doc, fetchFn: answer(200, '0 x\n'), address: async () => ({ url: STUDSTASH }) }), 'opened');
  const before = fakeApp({ config: saved });
  assert.equal(await initOpenLink(before.app, { href: link(FILE), history: before.history, doc: before.doc, address: async () => null }), 'failed');
});
