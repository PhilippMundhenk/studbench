import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPin, initPinPanel, keyboardBox, pinRequired, verifyPin } from '../../public/js/pin.js';

test('the served config says whether a PIN is set; the PIN itself is never in it', () => {
  assert.equal(pinRequired({ kids: { pin: '' } }), false);
  assert.equal(pinRequired({ kids: { pin: 'set' } }), true);
  assert.equal(pinRequired({}), false);
  assert.equal(pinRequired(undefined), false);
});

const answer = (status) => async () => ({ ok: status >= 200 && status < 300, status });

test('verifyPin sends the PIN to the server and explains the answer in plain words', async () => {
  const sent = [];
  const fetchFn = async (url, init) => { sent.push([url, init.method, init.headers['X-Studbench'], init.body]); return { ok: true, status: 200 }; };
  assert.deepEqual(await verifyPin('4711', fetchFn), { ok: true, message: '' });
  assert.deepEqual(sent, [['api/kids-pin', 'POST', 'kids-pin', '{"pin":"4711"}']]);
  assert.match((await verifyPin('1', answer(403))).message, /not right/);
  assert.match((await verifyPin('1', answer(500))).message, /could not be checked/);
  assert.match((await verifyPin('1', async () => { throw new Error('down'); })).message, /cannot be reached/);
});

function make({ required = true, correct = '4711', typed = [], now = { t: 0 } } = {}) {
  const asked = [];
  const queue = [...typed];
  const pin = createPin({
    required: () => required,
    ask: async (message) => { asked.push(message); return queue.shift() ?? null; },
    verify: async (value) => (value === correct ? { ok: true, message: '' } : { ok: false, message: 'That PIN is not right. Try again.' }),
    now: () => now.t,
  });
  return { pin, asked, now };
}

test('no PIN set: grown-up actions go ahead without a question', async () => {
  const { pin, asked } = make({ required: false });
  assert.equal(await pin.require('x'), true);
  assert.deepEqual(asked, []);
  assert.equal(pin.header, '');
});

test('the right PIN lets the action go on and is remembered for five minutes', async () => {
  const { pin, asked, now } = make({ typed: ['4711'] });
  assert.equal(await pin.require('Type the PIN.'), true);
  assert.deepEqual(asked, ['Type the PIN.']);
  assert.equal(pin.header, '4711');
  assert.equal(await pin.require(), true); // remembered
  assert.equal(asked.length, 1);
  now.t = 5 * 60 * 1000 + 1;
  assert.equal(pin.header, '');
  assert.equal(await pin.require('again'), false); // asked again; nothing typed
  assert.equal(asked.length, 2);
});

test('a wrong PIN says so and asks again; giving up says no; forget drops the memory', async () => {
  const { pin, asked } = make({ typed: ['0000', '1111', '4711'] });
  assert.equal(await pin.require('first'), true);
  assert.deepEqual(asked, ['first', 'That PIN is not right. Try again.', 'That PIN is not right. Try again.']);
  pin.forget();
  assert.equal(pin.header, '');
  const quitter = make({ typed: ['0000'] });
  assert.equal(await quitter.pin.require(), false);
});

test('the PIN panel gives the typed text, or null; Enter and Escape work', async () => {
  const handlers = {};
  const style = () => ({ removeProperty(name) { delete this[name]; } });
  const el = (extra = {}) => ({ addEventListener: (type, fn) => { handlers[`${extra.name}:${type}`] = fn; }, hidden: true, value: '', textContent: '', dataset: {}, style: style(), focus() { this.focused = true; }, ...extra });
  const ui = { panel: el({ name: 'panel' }), input: el({ name: 'input' }), ok: el({ name: 'ok' }), cancel: el({ name: 'cancel' }), status: el({ name: 'status' }) };
  const ask = initPinPanel(ui);
  let result = ask('Type it.');
  assert.equal(ui.panel.hidden, false);
  assert.equal(ui.status.textContent, 'Type it.');
  assert.equal(ui.status.dataset.state, 'error');
  ui.input.value = '1234';
  handlers['ok:click']();
  assert.equal(await result, '1234');
  assert.equal(ui.panel.hidden, true);
  assert.equal(ui.input.value, '');
  result = ask('');
  assert.equal(ui.status.dataset.state, 'info');
  handlers['cancel:click']();
  assert.equal(await result, null);
  result = ask('');
  ui.input.value = '99';
  let prevented = 0;
  handlers['input:keydown']({ key: 'Enter', preventDefault: () => { prevented += 1; } });
  assert.equal(await result, '99');
  result = ask('');
  handlers['input:keydown']({ key: 'Escape' });
  assert.equal(await result, null);
  handlers['input:keydown']({ key: 'a' });
  handlers['ok:click'](); // nobody is waiting: nothing happens
  assert.equal(prevented, 1);
});

test('with an on-screen keyboard the PIN panel sits in the part of the page it leaves free (#139)', () => {
  assert.equal(keyboardBox(undefined, 844), null); // an old browser: the CSS place
  assert.equal(keyboardBox({ offsetTop: 0, offsetLeft: 0, width: 390, height: 844 }, 844), null); // nothing covered
  assert.deepEqual(keyboardBox({ offsetTop: 0, offsetLeft: 0, width: 390, height: 400 }, 844), { top: 8, left: 8, width: 374, maxHeight: 384 });
  assert.deepEqual(keyboardBox({ offsetTop: 100, offsetLeft: 0, width: 1180, height: 400 }, 820), { top: 108, left: 310, width: 560, maxHeight: 384 });

  // the panel follows the visual viewport while it is open, and goes back to its place
  const listeners = {};
  const viewport = { offsetTop: 0, offsetLeft: 0, width: 390, height: 844, addEventListener: (type, fn) => { listeners[type] = fn; } };
  const win = { innerHeight: 844, visualViewport: viewport };
  const el = () => ({ addEventListener() {}, hidden: true, value: '', dataset: {}, style: { removeProperty(name) { delete this[name]; } }, focus() {} });
  const ui = { panel: el(), input: el(), ok: { ...el(), scrollIntoView(o) { this.scrolled = o; } }, cancel: el(), status: el() };
  const ask = initPinPanel(ui, win);
  ask('');
  assert.equal(ui.panel.dataset.keyboard, 'false');
  viewport.height = 400;
  listeners.resize();
  assert.equal(ui.panel.dataset.keyboard, 'true');
  assert.equal(ui.panel.style.top, '8px');
  assert.equal(ui.panel.style.maxHeight, '384px');
  assert.deepEqual(ui.ok.scrolled, { block: 'nearest' });
  viewport.offsetTop = 50;
  listeners.scroll();
  assert.equal(ui.panel.style.top, '58px');
  viewport.offsetTop = 0;
  viewport.height = 844;
  listeners.resize();
  assert.equal(ui.panel.dataset.keyboard, 'false');
  assert.equal(ui.panel.style.top, undefined);
});
