import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HELP_KEY, initGestureHelp, wasSeen } from '../../public/js/gesture-help.js';

function element(extra = {}) {
  const handlers = {};
  return {
    handlers,
    addEventListener: (type, fn) => { handlers[type] = fn; },
    focus() { this.focused = true; },
    getClientRects: () => [1],
    ...extra,
  };
}

function setup({ storage, touch }) {
  const dialog = element({ hidden: true, open: false, showModal() { this.open = true; }, close() { this.open = false; } });
  const details = { open: true };
  const ui = { dialog, close: element(), show: element({ closest: () => details }), menuButton: element(), scene: element() };
  const steps = [];
  const back = { opened: () => steps.push('opened'), closed: () => steps.push('closed') };
  return { ui, details, steps, help: initGestureHelp(ui, { storage, touch, back }) };
}

const memory = (value = null) => {
  const data = new Map(value ? [[HELP_KEY, value]] : []);
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) };
};

test('the gesture help opens once on a touch screen and is marked seen when it closes (#139)', () => {
  const storage = memory();
  const { ui, steps } = setup({ storage, touch: true });
  assert.equal(ui.dialog.open, true);
  assert.equal(ui.close.focused, true);
  ui.close.handlers.click();
  assert.equal(ui.dialog.open, false);
  assert.equal(ui.dialog.hidden, true);
  assert.equal(wasSeen(storage), true);
  assert.equal(ui.scene.focused, true); // it opened by itself: the focus goes to the view
  assert.deepEqual(steps, ['opened', 'closed']);
  ui.close.handlers.click(); // closed already: nothing
  assert.deepEqual(steps, ['opened', 'closed']);
  // seen: it does not open by itself again, and never with a mouse
  assert.equal(setup({ storage, touch: true }).ui.dialog.open, false);
  assert.equal(setup({ storage: memory(), touch: false }).ui.dialog.open, false);
});

test('the menu shows it again; Escape and a tap beside the card close it (#139)', () => {
  const { ui, details } = setup({ storage: memory('seen'), touch: true });
  ui.show.handlers.click();
  assert.equal(details.open, false);
  assert.equal(ui.dialog.open, true);
  let prevented = false;
  ui.dialog.handlers.cancel({ preventDefault: () => { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(ui.dialog.open, false);
  assert.equal(ui.menuButton.focused, true);
  ui.show.handlers.click();
  ui.dialog.handlers.click({ target: {} }); // on the card: stays
  assert.equal(ui.dialog.open, true);
  ui.dialog.handlers.click({ target: ui.dialog });
  assert.equal(ui.dialog.open, false);
});

test('a browser that refuses storage shows the help at every start and does not fail (#139)', () => {
  const refusing = { getItem() { throw new Error('off'); }, setItem() { throw new Error('off'); } };
  assert.equal(wasSeen(refusing), false);
  const { ui } = setup({ storage: refusing, touch: true });
  assert.equal(ui.dialog.open, true);
  ui.close.handlers.click();
  assert.equal(ui.dialog.open, false);
});
