import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cameraAction, isTyping, ORBIT_STEP, PAN_STEP, ZOOM_STEP } from '../../public/js/keys.js';

const key = (k, extra = {}) => cameraAction({ key: k, target: { tagName: 'BODY' }, ...extra });

test('arrows orbit the camera', () => {
  assert.deepEqual(key('ArrowLeft'), { type: 'orbit', left: ORBIT_STEP, up: 0 });
  assert.deepEqual(key('ArrowRight'), { type: 'orbit', left: -ORBIT_STEP, up: 0 });
  assert.deepEqual(key('ArrowUp'), { type: 'orbit', left: 0, up: ORBIT_STEP });
  assert.deepEqual(key('ArrowDown'), { type: 'orbit', left: 0, up: -ORBIT_STEP });
});

test('Shift+arrows pan', () => {
  assert.deepEqual(key('ArrowLeft', { shiftKey: true }), { type: 'pan', dx: -PAN_STEP, dy: 0 });
  assert.deepEqual(key('ArrowDown', { shiftKey: true }), { type: 'pan', dx: 0, dy: PAN_STEP });
});

test('+ and - zoom, Home resets', () => {
  assert.deepEqual(key('+'), { type: 'zoom', factor: ZOOM_STEP });
  assert.deepEqual(key('='), { type: 'zoom', factor: ZOOM_STEP });
  assert.deepEqual(key('-'), { type: 'zoom', factor: 1 / ZOOM_STEP });
  assert.deepEqual(key('_'), { type: 'zoom', factor: 1 / ZOOM_STEP });
  assert.deepEqual(key('Home'), { type: 'reset' });
});

test('other keys, modifiers and typing in a field are not camera keys', () => {
  assert.equal(key('a'), null);
  assert.equal(key('ArrowLeft', { ctrlKey: true }), null);
  assert.equal(key('ArrowLeft', { altKey: true }), null);
  assert.equal(key('+', { metaKey: true }), null);
  assert.equal(key('ArrowLeft', { target: { tagName: 'INPUT' } }), null);
  assert.equal(key('ArrowLeft', { target: { tagName: 'DIV', isContentEditable: true } }), null);
});

test('isTyping knows form fields', () => {
  assert.equal(isTyping(null), false);
  assert.equal(isTyping({ tagName: 'SELECT' }), true);
  assert.equal(isTyping({ tagName: 'TEXTAREA' }), true);
  assert.equal(isTyping({ tagName: 'CANVAS' }), false);
});
