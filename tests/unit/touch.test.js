import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DOUBLE_TAP_MS, LATE_MS, LONG_PRESS_MS, PICKUP_MS, PICK_RADIUS, TAP_SLOP, TWIST_START, VIEW_TURN, coverOf, holdTimer, isDoubleTap, nearestWithin, pickUp, nextUnder, onAny, orbitBy, placeBar, pressKind, rectDistance, ringPoints, sameSpot, sideTarget, tapAction, travelled, twoFingers } from '../../public/js/touch.js';

test('a finger is still a tap within the slop, a drag beyond it', () => {
  assert.equal(TAP_SLOP, 10);
  assert.ok(LONG_PRESS_MS >= 400);
  assert.equal(travelled({ x: 0, y: 0 }, { x: 6, y: 8 }), false); // exactly 10 px
  assert.equal(travelled({ x: 0, y: 0 }, { x: 8, y: 8 }), true);
  assert.equal(travelled({ x: 0, y: 0 }, { x: 8, y: 8 }, 20), false);
});

test('the hit tolerance finds the nearest part within 24 px of the finger', () => {
  const r = { left: 100, top: 100, right: 120, bottom: 110 };
  assert.equal(rectDistance({ x: 110, y: 105 }, r), 0);
  assert.equal(rectDistance({ x: 90, y: 105 }, r), 10);
  assert.equal(rectDistance({ x: 123, y: 114 }, r), 5);
  const parts = [{ id: 1, rect: r }, { id: 2, rect: { left: 140, top: 100, right: 160, bottom: 110 } }];
  assert.equal(PICK_RADIUS, 24);
  assert.equal(nearestWithin({ x: 128, y: 105 }, parts), 1);
  assert.equal(nearestWithin({ x: 133, y: 105 }, parts), 2);
  assert.equal(nearestWithin({ x: 110, y: 140 }, parts), null);
  assert.equal(nearestWithin({ x: 110, y: 140 }, parts, 40), 1);
  assert.equal(nearestWithin({ x: 0, y: 0 }, []), null);
});

test('only a selected part moves under a finger; elsewhere the camera turns or, selecting more, a box', () => {
  assert.equal(pressKind({ hit: true, selected: true, more: false }), 'part');
  assert.equal(pressKind({ hit: true, selected: false, more: false }), 'camera');
  assert.equal(pressKind({ hit: true, selected: false, more: true }), 'camera');
  assert.equal(pressKind({ hit: false, selected: false, more: false }), 'camera');
  assert.equal(pressKind({ hit: false, selected: false, more: true }), 'box');
});

test('a tap selects, toggles with Select more, keeps a selected part and clears on empty space', () => {
  assert.equal(tapAction({ hit: true, selected: false, more: false, any: false }), 'select');
  assert.equal(tapAction({ hit: true, selected: true, more: false, any: true }), 'keep');
  assert.equal(tapAction({ hit: true, selected: true, more: true, any: true }), 'toggle');
  assert.equal(tapAction({ hit: true, selected: false, more: true, any: true }), 'toggle');
  assert.equal(tapAction({ hit: false, selected: false, more: false, any: true }), 'clear');
  assert.equal(tapAction({ hit: false, selected: false, more: false, any: false }), 'none');
  assert.equal(tapAction({ hit: false, selected: false, more: true, any: true }), 'none');
});

test('the context bar goes above the selection, else below, else to the nearest free place', () => {
  const area = { width: 400, height: 400 };
  const size = { width: 200, height: 60 };
  assert.deepEqual(placeBar({ left: 180, top: 200, right: 220, bottom: 240 }, size, area), { left: 100, top: 128 });
  // too close to the top: below it
  assert.deepEqual(placeBar({ left: 180, top: 20, right: 220, bottom: 60 }, size, area), { left: 100, top: 72 });
  // kept inside the view at the sides
  assert.equal(placeBar({ left: 0, top: 200, right: 20, bottom: 240 }, size, area).left, 8);
  assert.equal(placeBar({ left: 380, top: 200, right: 400, bottom: 240 }, size, area).left, 192);
  // a control above the selection: below it instead
  assert.deepEqual(placeBar({ left: 180, top: 200, right: 220, bottom: 240 }, size, area, [{ left: 0, top: 100, right: 400, bottom: 190 }]), { left: 100, top: 252 });
  // above and below taken: the free place nearest to the selection, never on it
  const at = placeBar({ left: 180, top: 150, right: 220, bottom: 250 }, size, area, [{ left: 0, top: 0, right: 400, bottom: 80 }, { left: 0, top: 262, right: 400, bottom: 400 }]);
  assert.ok(at.top >= 80 && at.top + 60 <= 262);
  assert.ok(at.top + 60 <= 150 || at.top >= 250);
  // nowhere free (the selection fills the view): at the bottom
  assert.deepEqual(placeBar({ left: 0, top: 0, right: 400, bottom: 400 }, size, area), { left: 100, top: 332 });
  // a small view whose bottom holds the build buttons (#137, #215): over the selection, never over the
  // buttons, as far from the selection's middle as it can (#237)
  const buttons = [{ left: 0, top: 300, right: 400, bottom: 400 }];
  assert.deepEqual(placeBar({ left: 0, top: 0, right: 400, bottom: 400 }, size, area, buttons), { left: 100, top: 8 });
  // a view smaller than the bar
  assert.deepEqual(placeBar({ left: 0, top: 0, right: 10, bottom: 10 }, size, { width: 100, height: 40 }), { left: 8, top: 8 });
});

test('the other parts stay tappable: a part counts as blocked only when every place it is tapped at is covered (#237)', () => {
  const spot = (x, y) => ({ left: x - 12, top: y - 12, right: x + 12, bottom: y + 12 });
  const parts = [[spot(50, 50), spot(50, 80)], [spot(200, 50)], []];
  assert.deepEqual(coverOf([], parts), { blocked: 0, covered: 0 });
  assert.deepEqual(coverOf([{ left: 0, top: 0, right: 100, bottom: 60 }], parts), { blocked: 0, covered: 1 }); // the first keeps its lower place
  assert.deepEqual(coverOf([{ left: 0, top: 0, right: 100, bottom: 100 }], parts), { blocked: 1, covered: 2 });
  assert.deepEqual(coverOf([{ left: 0, top: 0, right: 100, bottom: 100 }, { left: 190, top: 40, right: 210, bottom: 60 }], parts), { blocked: 2, covered: 3 });
  assert.deepEqual(coverOf([{ left: 0, top: 0, right: 400, bottom: 400 }]), { blocked: 0, covered: 0 }); // no parts
});

test('the context bar keeps clear of where the other parts are tapped, else leaves each part one place (#237)', () => {
  const area = { width: 400, height: 400 };
  const size = { width: 200, height: 60 };
  const sel = { left: 180, top: 200, right: 220, bottom: 240 };
  const spot = (x, y) => ({ left: x - 12, top: y - 12, right: x + 12, bottom: y + 12 });
  // a part above the selection: the bar goes below it instead of on the part
  assert.deepEqual(placeBar(sel, size, area, [], 12, 8, { spots: [[spot(200, 150)]] }), { left: 100, top: 252 });
  // parts all round: a place that covers one of a part's two places, never both
  const spots = [[spot(200, 150), spot(200, 300)], [spot(60, 220), spot(340, 220)]];
  const at = placeBar(sel, size, area, [], 12, 8, { spots });
  assert.equal(coverOf([{ left: at.left, top: at.top, right: at.left + 200, bottom: at.top + 60 }], spots).blocked, 0);
  // no place leaves a part free: as before (above the selection), or null when asked to be strict
  const everywhere = [[{ left: 0, top: 0, right: 400, bottom: 400 }]];
  assert.deepEqual(placeBar(sel, size, area, [], 12, 8, { spots: everywhere }), { left: 100, top: 128 });
  assert.equal(placeBar(sel, size, area, [], 12, 8, { spots: everywhere, strict: true }), null);
  // strict without parts: the usual place
  assert.deepEqual(placeBar(sel, size, area, [], 12, 8, { strict: true }), { left: 100, top: 128 });
});

test('the bars never overlap: a bar moves sideways before it covers another one (#215)', () => {
  const area = { width: 400, height: 400 };
  const size = { width: 100, height: 60 };
  const selection = { left: 150, top: 120, right: 250, bottom: 300 };
  const build = { left: 100, top: 330, right: 300, bottom: 400 };
  const top = { left: 0, top: 0, right: 400, bottom: 60 };
  const at = placeBar(selection, size, area, [build, top]);
  assert.deepEqual(at, { left: 48, top: 176 }); // beside the selection, the nearest free place
  // nothing leaves the other bars free: the place that covers the least of them
  const full = { left: 0, top: 0, right: 400, bottom: 400 };
  // (over the selection: the free row farthest from its middle, #237)
  assert.deepEqual(placeBar(full, size, area, [{ left: 0, top: 0, right: 400, bottom: 200 }, { left: 0, top: 300, right: 400, bottom: 400 }]), { left: 150, top: 240 });
  assert.deepEqual(placeBar(full, size, area, [full]), { left: 150, top: 332 });
});

test('the bar leaves a ring of room around the selection for its handles (#212, #215)', () => {
  const area = { width: 400, height: 400 };
  const size = { width: 200, height: 60 };
  const selection = { left: 180, top: 200, right: 220, bottom: 240 };
  assert.deepEqual(placeBar(selection, size, area, [], 12, 8, { room: 64 }), { left: 100, top: 64 });
  // no room for the ring above or below: right next to the selection, as before
  assert.deepEqual(placeBar({ left: 180, top: 100, right: 220, bottom: 300 }, size, area, [], 12, 8, { room: 64 }), { left: 100, top: 28 });
});

test('a bar can also keep clear of the parts around the selection', () => {
  const area = { width: 400, height: 400 };
  const size = { width: 64, height: 64 };
  const deleted = { left: 180, top: 200, right: 220, bottom: 240 };
  const part = { left: 150, top: 100, right: 250, bottom: 190 }; // a part right above the deleted one
  const at = placeBar(deleted, size, area, [part]);
  assert.deepEqual(at, { left: 168, top: 252 });
});

test('a palette tile comes along into the view: sideways, after a hold or with the mouse; a swipe up or down scrolls (#211)', () => {
  assert.equal(PICKUP_MS, 250);
  assert.ok(VIEW_TURN > 0 && VIEW_TURN < Math.PI / 2);
  assert.equal(pickUp({ dx: 4, dy: 6, held: 0 }), 'wait'); // within the slop
  assert.equal(pickUp({ dx: 30, dy: 8, held: 0 }), 'pick'); // sideways out of the side drawer
  assert.equal(pickUp({ dx: -30, dy: -12, held: 0 }), 'pick');
  assert.equal(pickUp({ dx: 5, dy: -40, held: 0 }), 'scroll'); // the list scrolls as before
  assert.equal(pickUp({ dx: 5, dy: -40, held: PICKUP_MS }), 'pick'); // held a moment first: up into the view
  assert.equal(pickUp({ dx: 0, dy: 40, held: 0, mouse: true }), 'pick');
});

test('one finger orbits like OrbitControls: a view-height drag is a full turn', () => {
  const turn = orbitBy(300, -150, 300);
  assert.ok(Math.abs(turn.left - 2 * Math.PI) < 1e-9);
  assert.ok(Math.abs(turn.up + Math.PI) < 1e-9);
});

test('two fingers: moving together pans, spreading zooms, turning twists', () => {
  const a = { x: 100, y: 100 };
  const b = { x: 200, y: 100 };
  const together = twoFingers([a, b], [{ x: 110, y: 120 }, { x: 210, y: 120 }]);
  assert.deepEqual(together.pan, { x: 10, y: 20 });
  assert.equal(together.scale, 1);
  assert.equal(together.twist, 0);
  const pinch = twoFingers([a, b], [{ x: 50, y: 100 }, { x: 250, y: 100 }]);
  assert.deepEqual(pinch.pan, { x: 0, y: 0 });
  assert.equal(pinch.scale, 2);
  const twist = twoFingers([a, b], [{ x: 150, y: 50 }, { x: 150, y: 150 }]);
  assert.ok(Math.abs(twist.twist - Math.PI / 2) < 1e-9);
  assert.equal(Math.round(twist.scale * 100), 100);
  // across ±180° the twist stays small
  assert.ok(Math.abs(twoFingers([{ x: 0, y: 0 }, { x: -100, y: 1 }], [{ x: 0, y: 0 }, { x: -100, y: -1 }]).twist) < 0.1);
  assert.ok(Math.abs(twoFingers([{ x: 0, y: 0 }, { x: -100, y: -1 }], [{ x: 0, y: 0 }, { x: -100, y: 1 }]).twist) < 0.1);
  assert.equal(twoFingers([a, a], [a, b]).scale, 1); // fingers on one point: no zoom
  assert.ok(TWIST_START > 0.1 && TWIST_START < 0.5);
});

test('a double-tap is two taps on the same part, close in time and place', () => {
  const first = { id: 3, x: 100, y: 100, t: 1000 };
  assert.equal(isDoubleTap(null, first), false);
  assert.equal(isDoubleTap(first, { id: 3, x: 105, y: 98, t: 1000 + DOUBLE_TAP_MS }), true);
  assert.equal(isDoubleTap(first, { id: 3, x: 105, y: 98, t: 1001 + DOUBLE_TAP_MS }), false);
  assert.equal(isDoubleTap(first, { id: 4, x: 100, y: 100, t: 1100 }), false);
  assert.equal(isDoubleTap(first, { id: 3, x: 100 + PICK_RADIUS + 1, y: 100, t: 1100 }), false);
  assert.equal(isDoubleTap({ ...first, id: null }, { ...first, id: null, t: 1100 }), false);
});

test('a tap on a side face puts the part next to that face, on the same level', () => {
  const foot = { w: 4, d: 2 };
  // the front face (towards -Z) of a part standing on the plate
  assert.deepEqual(sideTarget({ point: { x: 3, y: -10, z: -20 }, normal: { x: 0, y: 0, z: -1 }, bottom: 0 }, foot), { x: 3, z: -40, surface: 0 });
  // the right face (+X) of a part standing on another one (bottom at -24)
  assert.deepEqual(sideTarget({ point: { x: 40, y: -30, z: 5 }, normal: { x: 0.99, y: 0, z: 0.1 }, bottom: -24 }, foot), { x: 80, z: 5, surface: -24 });
  assert.deepEqual(sideTarget({ point: { x: -40, y: -30, z: 5 }, normal: { x: -1, y: 0, z: 0 }, bottom: 0 }, { w: 1, d: 1 }), { x: -50, z: 5, surface: 0 });
  // a top face: no side target (the part stacks)
  assert.equal(sideTarget({ point: { x: 0, y: -24, z: 0 }, normal: { x: 0, y: -1, z: 0 }, bottom: 0 }, foot), null);
});

test('a tap on a sign or status line over the view is on it, not on the view (#151)', () => {
  const sign = { left: 10, top: 10, right: 66, bottom: 66 };
  assert.equal(onAny({ x: 38, y: 38 }, [sign]), true);
  assert.equal(onAny({ x: 66, y: 10 }, [null, sign]), true); // the edge counts
  assert.equal(onAny({ x: 67, y: 38 }, [sign]), false);
  assert.equal(onAny({ x: 38, y: 38 }, []), false);
});

test('rays around the finger go out ring by ring, nearest first, to the tolerance (#174)', () => {
  const points = ringPoints({ x: 100, y: 100 });
  assert.equal(points.length, 3 * 8); // rings at 8, 16 and 24 px
  const distances = points.map((p) => Math.round(Math.hypot(p.x - 100, p.y - 100)));
  assert.deepEqual([...new Set(distances)], [8, 16, 24]);
  assert.deepEqual(distances, [...distances].sort((a, b) => a - b));
  assert.deepEqual(ringPoints({ x: 0, y: 0 }, 10, 10, 4).map((p) => [Math.round(p.x) + 0, Math.round(p.y) + 0]), [[10, 0], [0, 10], [-10, 0], [0, -10]]);
  assert.deepEqual(ringPoints({ x: 0, y: 0 }, 4), []);
});

test('a second tap on the same spot picks the next part under the finger, round again (#174)', () => {
  assert.equal(sameSpot(null, { x: 0, y: 0 }), false);
  assert.equal(sameSpot({ x: 0, y: 0 }, { x: 6, y: 8 }), true);
  assert.equal(sameSpot({ x: 0, y: 0 }, { x: 30, y: 0 }), false);
  assert.equal(nextUnder([7, 3], 7), 3); // door, then the frame around it
  assert.equal(nextUnder([7, 3], 3), 7); // and the door again
  assert.equal(nextUnder([1, 2, 3], 3), 1);
  assert.equal(nextUnder([7], 7), null); // nothing else there
  assert.equal(nextUnder([7, 3], 9), null); // the selected part is not under the finger
});

test('a long press fires on a timer that comes on time; a late one waits once more for a waiting lift (#200, #206)', () => {
  let clock = 0;
  const timers = new Map();
  let next = 1;
  const later = (fn, ms) => { timers.set(next, { fn, at: clock + ms }); return next++; };
  const cancel = (id) => timers.delete(id);
  const run = (at) => { // the page is free again at `at`: the due timers run
    clock = at;
    for (const [id, t] of [...timers]) if (t.at <= clock) { timers.delete(id); t.fn(); }
  };
  const opts = { now: () => clock, later, cancel };
  let fired = 0;
  // on time: fires
  holdTimer(() => { fired += 1; }, LONG_PRESS_MS, opts);
  run(LONG_PRESS_MS + 10);
  assert.equal(fired, 1);
  // late (a busy page): waits LATE_MS more, the lift that was waiting cancels it
  clock = 0;
  const stop = holdTimer(() => { fired += 1; }, LONG_PRESS_MS, opts);
  run(LONG_PRESS_MS + 400);
  assert.equal(fired, 1);
  assert.equal(timers.size, 1);
  stop();
  run(LONG_PRESS_MS + 400 + LATE_MS);
  assert.equal(fired, 1);
  // late, and the finger is still down: fires once a tick comes on time
  clock = 0;
  holdTimer(() => { fired += 1; }, LONG_PRESS_MS, opts);
  run(LONG_PRESS_MS + 400);
  run(LONG_PRESS_MS + 400 + LATE_MS * 3); // late again
  assert.equal(fired, 1);
  run(LONG_PRESS_MS + 400 + LATE_MS * 4);
  assert.equal(fired, 2);
  // the defaults: the real clock and timers
  const real = holdTimer(() => {});
  real();
});

test('a long press is decided only after the input waiting in the queue (#233)', async () => {
  const { afterInput } = await import('../../public/js/touch.js');
  // no frames (node): at once
  let ran = 0;
  afterInput(() => { ran += 1; });
  assert.equal(ran, 1);
  // with frames: after the next frame and one task
  const frames = [];
  globalThis.requestAnimationFrame = (f) => frames.push(f);
  try {
    const tasks = [];
    afterInput(() => { ran += 1; }, (f) => tasks.push(f));
    assert.equal(ran, 1);
    frames.shift()();
    assert.equal(ran, 1);
    tasks.shift()();
    assert.equal(ran, 2);
    // the timer is on time, but a move waiting in the queue cancels the press before it decides
    let fired = 0;
    const timers = [];
    const stop = holdTimer(() => { fired += 1; }, LONG_PRESS_MS, { now: () => 0, later: (f) => { timers.push(f); return timers.length; }, cancel: () => {} });
    timers.shift()(); // on time: waits for the input first
    stop(); // the waiting move ends the press
    frames.shift()();
    timers.shift()();
    assert.equal(fired, 0);
  } finally {
    delete globalThis.requestAnimationFrame;
  }
});

test('a quick one-finger swipe while placing is not an aim (#240): far, quick and lifted on the move', async () => {
  const { SWIPE_MS, SWIPE_PX, SWIPE_REST_MS, swipedAcross } = await import('../../public/js/touch.js');
  assert.equal(swipedAcross({ far: 156, ms: 460, rest: 100 }), true, 'the re-check\'s swipe on a phone');
  assert.equal(swipedAcross({ far: SWIPE_PX - 1, ms: 300, rest: 0 }), false, 'a short slide aims');
  assert.equal(swipedAcross({ far: 200, ms: SWIPE_MS, rest: 0 }), false, 'a slow stroke aims');
  assert.equal(swipedAcross({ far: 200, ms: 500, rest: SWIPE_REST_MS }), false, 'a finger that rested before the lift aims');
});
