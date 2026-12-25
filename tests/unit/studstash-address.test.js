import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initStudstashAddress, loadAddress, saveAddress, validAddress } from '../../public/js/studstash-address.js';

const answer = (status, data, raw) => async () => ({ ok: status >= 200 && status < 300, status, json: async () => { if (raw) throw new Error('not json'); return data; } });
const down = async () => { throw new TypeError('Failed to fetch'); };

test('an address is empty or plain http(s)', () => {
  for (const ok of ['', 'http://192.168.1.20:8080', 'https://studstash.example/', 'http://[::1]:80/sub/']) assert.equal(validAddress(ok), true, ok);
  for (const bad of ['studstash', 'ftp://x', 'javascript:alert(1)', 'http://', 'http://a b', `http://${'a'.repeat(200)}`]) assert.equal(validAddress(bad), false, bad);
});

test('the server state is read, and a server without the setting gives null', async () => {
  assert.deepEqual(await loadAddress(answer(200, { url: 'http://s.lan/', locked: true, pin: true })), { url: 'http://s.lan/', locked: true, pin: true });
  assert.deepEqual(await loadAddress(answer(200, { url: '' })), { url: '', locked: false, pin: false });
  assert.equal(await loadAddress(answer(404, null)), null);
  assert.equal(await loadAddress(answer(200, { nope: 1 })), null);
  assert.equal(await loadAddress(answer(200, null, true)), null);
  assert.equal(await loadAddress(down), null);
});

test('saving sends the header and the PIN, and explains every refusal in plain words', async () => {
  const sent = [];
  const fetchFn = async (url, init) => { sent.push([url, init.method, init.headers, init.body]); return { ok: true, status: 200 }; };
  assert.deepEqual(await saveAddress('http://s.lan/', { pinHeader: '4711', fetchFn }), { ok: true, message: '' });
  assert.deepEqual(sent[0], ['api/studstash-url', 'POST', { 'X-Studbench': 'studstash-url', 'Content-Type': 'application/json', 'X-Studbench-Pin': '4711' }, '{"url":"http://s.lan/"}']);
  await saveAddress('', { fetchFn });
  assert.equal('X-Studbench-Pin' in sent[1][2], false);
  for (const [status, error, text] of [[403, 'pin', /PIN is not right/], [409, 'locked', /environment/], [400, 'url', /http:\/\//], [500, 'storage', /data folder/], [500, 'x', /could not be saved/]]) {
    const r = await saveAddress('http://s.lan/', { fetchFn: answer(status, { error }) });
    assert.equal(r.ok, false);
    assert.match(r.message, text);
  }
  assert.match((await saveAddress('http://s.lan/', { fetchFn: answer(500, null, true) })).message, /could not be saved/);
  assert.match((await saveAddress('http://s.lan/', { fetchFn: down })).message, /cannot be reached/);
});

function fakeUi() {
  const handlers = {};
  const make = (name, extra = {}) => ({ hidden: true, disabled: false, textContent: '', dataset: {}, value: '', addEventListener: (type, fn) => { handlers[`${type}:${name}`] = fn; }, ...extra });
  const ui = { box: make('box'), input: make('input'), locked: make('locked'), save: make('save', { hidden: false }), test: make('test'), reload: make('reload'), status: make('status') };
  return { ui, click: (name) => handlers[`click:${name}`]() };
}

test('the box stays hidden without the setting, and in the service mode', async () => {
  const { ui } = fakeUi();
  assert.equal(await initStudstashAddress({ config: { mode: 'service' } }, ui, { fetchFn: answer(200, { url: '' }) }), null);
  assert.equal(await initStudstashAddress({ config: { mode: 'home' } }, ui, { fetchFn: answer(404, null) }), null);
  assert.equal(ui.box.hidden, true);
});

test('a locked address is shown read-only', async () => {
  const { ui } = fakeUi();
  await initStudstashAddress({ config: { mode: 'home', studstashUrl: 'http://env.lan/' } }, ui, { fetchFn: answer(200, { url: 'http://env.lan/', locked: true }) });
  assert.deepEqual([ui.box.hidden, ui.input.value, ui.input.readOnly, ui.save.hidden, ui.locked.hidden, ui.test.disabled], [false, 'http://env.lan/', true, true, false, false]);
});

test('saving: checks the address, asks for the PIN, saves and offers the reload', async () => {
  const { ui, click } = fakeUi();
  let pinOk = false;
  let forgotten = 0;
  const app = { config: { mode: 'home', studstashUrl: '' }, pin: { require: async () => pinOk, header: '4711', forget: () => { forgotten += 1; } } };
  let result = { status: 200, data: { ok: true } };
  const reloads = [];
  await initStudstashAddress(app, ui, {
    fetchFn: async (url, init) => (init?.method === 'POST' ? answer(result.status, result.data)() : answer(200, { url: '', pin: true })()),
    win: { location: { reload: () => reloads.push(1) } },
  });
  assert.equal(ui.test.disabled, true, 'nothing to test without an address');
  ui.input.value = 'studstash';
  await click('save');
  assert.match(ui.status.textContent, /must start with http/);
  ui.input.value = ' http://s.lan:8080/ ';
  ui.status.textContent = '';
  await click('save');
  assert.equal(ui.status.textContent, '', 'no PIN, no request: the question was cancelled');
  pinOk = true;
  result = { status: 403, data: { error: 'pin' } };
  await click('save');
  assert.deepEqual([forgotten, ui.status.dataset.state], [1, 'error']);
  result = { status: 200, data: { ok: true } };
  await click('save');
  assert.deepEqual([ui.input.value, ui.reload.hidden, ui.status.dataset.state], ['http://s.lan:8080/', false, 'info']);
  assert.match(ui.status.textContent, /Reload the page/);
  ui.input.value = '';
  await click('save');
  assert.match(ui.status.textContent, /no Studstash address/);
  click('reload');
  assert.deepEqual(reloads, [1]);
});

test('test connection asks the address the page uses', async () => {
  const { ui, click } = fakeUi();
  const rows = { ok: true, parts: [{ part: '3001', color: '4', quantity: 2, missing: 0 }] };
  const calls = [];
  const app = { config: { mode: 'home', studstashUrl: 'http://s.lan:8080/' }, pin: {} };
  await initStudstashAddress(app, ui, {
    fetchFn: async (url) => { calls.push(url); return url === 'api/studstash-url' ? answer(200, { url: 'http://s.lan:8080/' })() : answer(200, rows)(); },
  });
  assert.equal(ui.test.disabled, false);
  await click('test');
  assert.match(ui.status.textContent, /Studstash at http:\/\/s\.lan:8080\/ answered with 1 lines/);
  assert.ok(calls.some((u) => u.startsWith('http://s.lan:8080/parts-export.php')));
  const { ui: ui3, click: click3 } = fakeUi();
  await initStudstashAddress(app, ui3, { fetchFn: async (url) => (url === 'api/studstash-url' ? answer(200, { url: 'http://s.lan:8080/' })() : answer(200, { ok: true, parts: [] })()) });
  await click3('test');
  assert.match(ui3.status.textContent, /answered with 0 lines/);
  const { ui: ui2, click: click2 } = fakeUi();
  await initStudstashAddress(app, ui2, { fetchFn: async (url) => (url === 'api/studstash-url' ? answer(200, { url: '' })() : down()) });
  await click2('test');
  assert.equal(ui2.status.dataset.state, 'error');
  assert.match(ui2.status.textContent, /did not answer/);
});
