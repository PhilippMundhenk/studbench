import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBack } from '../../public/js/menus.js';

/** A window with a history that counts its steps and fires popstate on back(), like a browser. */
function fakeWindow() {
  const listeners = [];
  const timers = [];
  const win = {
    steps: 1,
    history: {
      pushState() { win.steps += 1; },
      back() { win.steps -= 1; listeners.forEach((fn) => fn()); },
    },
    addEventListener: (type, fn) => { if (type === 'popstate') listeners.push(fn); },
    setTimeout: (fn) => timers.push(fn),
    runTimers: () => timers.splice(0).forEach((fn) => fn()),
    pressBack() { win.steps -= 1; listeners.forEach((fn) => fn()); },
  };
  return win;
}

test('Back closes what is open; closing it otherwise takes its history step away (#139)', () => {
  const win = fakeWindow();
  const back = createBack(win);
  const closed = [];
  const menu = () => closed.push('menu');
  const drawer = () => closed.push('drawer');
  back.opened(menu);
  back.opened(menu); // twice: one step
  assert.equal(win.steps, 2);
  back.opened(drawer);
  assert.equal(win.steps, 2);
  win.pressBack();
  assert.deepEqual(closed, ['drawer', 'menu']); // newest first
  back.closed(menu); // already closed by Back: nothing
  win.runTimers();
  assert.equal(win.steps, 1);

  // closed by its own button: the step goes again, and that popstate closes nothing
  back.opened(menu);
  assert.equal(win.steps, 2);
  back.closed(menu);
  win.runTimers();
  assert.equal(win.steps, 1);
  assert.deepEqual(closed, ['drawer', 'menu']);

  // from one menu to the next in the same moment: the step stays
  back.opened(menu);
  back.closed(menu);
  back.opened(drawer);
  win.runTimers();
  assert.equal(win.steps, 2);
  win.pressBack();
  assert.deepEqual(closed, ['drawer', 'menu', 'drawer']);
  win.pressBack(); // nothing open: the page's own Back, nothing to close
  assert.deepEqual(closed, ['drawer', 'menu', 'drawer']);
});
