import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FINGER, HANDLE_GAP, REPEAT_MS, SHAPES, TURN_ICONS, angleText, groundSteps, placePad } from '../../public/js/handles.js';
import { coverOf } from '../../public/js/touch.js';

const box = (left, top, right, bottom) => ({ left, top, right, bottom });
const steps = (s) => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v.step]));

test('the ground arrows follow the view: "left" is the screen\'s left, "away" goes up the screen (#212)', () => {
  // seen from the front: +X to the right, +Z towards the viewer (down the screen)
  assert.deepEqual(steps(groundSteps({ x: 30, y: 0 }, { x: 0, y: 20 })), { right: [1, 0], left: [-1, 0], away: [0, -1], toward: [0, 1] });
  // the view turned a quarter: +Z now points right, +X up the screen
  assert.deepEqual(steps(groundSteps({ x: 0, y: -20 }, { x: 30, y: 0 })), { right: [0, 1], left: [0, -1], away: [1, 0], toward: [-1, 0] });
  // from behind: everything the other way round
  assert.deepEqual(steps(groundSteps({ x: -30, y: 0 }, { x: 0, y: -20 })), { right: [-1, 0], left: [1, 0], away: [0, 1], toward: [0, -1] });
  // at 45 degrees (the start view): the axis most to the right wins, the other is away / towards
  const diagonal = groundSteps({ x: 20, y: 10 }, { x: -20, y: 10 });
  assert.deepEqual(steps(diagonal), { right: [1, 0], left: [-1, 0], away: [0, -1], toward: [0, 1] });
  // each arrow's icon points where it moves on the screen
  assert.equal(diagonal.right.angle, 27);
  assert.equal(diagonal.left.angle, -153);
  assert.equal(diagonal.away.angle, -27);
  assert.equal(diagonal.toward.angle, 153);
  // a degenerate view (from straight above, one axis without length) still gives four distinct moves
  const flat = steps(groundSteps({ x: 0, y: 0 }, { x: 0, y: 25 }));
  assert.equal(new Set(Object.values(flat).map(String)).size, 4);
});

test('the pad goes beside the selection, inside the view, clear of the bars and the finger (#212)', () => {
  const view = box(0, 0, 800, 600);
  const pad = { width: 156, height: 156 };
  const sel = box(300, 250, 400, 330);
  // right of it first, level with its middle
  assert.deepEqual(placePad(sel, pad, view), { left: 400 + HANDLE_GAP, top: 212 });
  // a bar on the right: the left side
  assert.deepEqual(placePad(sel, pad, view, { avoid: [box(410, 0, 800, 600)] }), { left: 300 - HANDLE_GAP - 156, top: 212 });
  // both sides taken: above, then below
  const sides = [box(0, 240, 290, 340), box(410, 240, 800, 340)];
  assert.deepEqual(placePad(sel, pad, view, { avoid: sides }), { left: 272, top: 250 - HANDLE_GAP - 156 });
  assert.deepEqual(placePad(sel, pad, view, { avoid: [...sides, box(0, 0, 800, 120)] }), { left: 272, top: 330 + HANDLE_GAP });
  // beside it, level with its top or bottom when its middle is taken (the context bar above it)
  assert.deepEqual(placePad(sel, pad, view, { avoid: [box(380, 160, 700, 240)] }), { left: 412, top: 250 });
  // rather not over another part: the left side; over parts only when nothing else is free
  assert.deepEqual(placePad(sel, pad, view, { prefer: [[box(420, 200, 500, 300)]] }), { left: 132, top: 212 });
  assert.deepEqual(placePad(sel, pad, view, { prefer: [[box(0, 0, 800, 600)]] }), { left: 412, top: 212 });
  // tiers: clear of the whole parts first, else of their middles
  assert.deepEqual(placePad(sel, pad, view, { prefer: [[box(0, 0, 800, 600)], [box(420, 280, 440, 300)]] }), { left: 132, top: 212 });
  // never where the finger is
  const finger = { x: 480, y: 290 };
  const off = placePad(sel, pad, view, { finger });
  const r = { left: off.left, top: off.top, right: off.left + 156, bottom: off.top + 156 };
  assert.ok(finger.x + FINGER <= r.left || finger.x - FINGER >= r.right || finger.y + FINGER <= r.top || finger.y - FINGER >= r.bottom);
  // nothing beside, above or below: the free place nearest to it (on the grid), or none
  const ring = [box(0, 0, 800, 200), box(0, 380, 800, 600), box(0, 0, 290, 600), box(410, 0, 470, 600)];
  assert.deepEqual(placePad(sel, { width: 60, height: 60 }, view, { avoid: ring }), { left: 472, top: 256 });
  assert.equal(placePad(sel, pad, view, { avoid: [box(0, 0, 800, 600)] }), null);
  assert.equal(placePad(sel, { width: 900, height: 100 }, view), null); // bigger than the view
});

test('the pad stays where it is while it can, and always while a finger is on it (#212)', () => {
  const view = box(0, 0, 800, 600);
  const pad = { width: 156, height: 156 };
  const previous = { left: 420, top: 200 };
  // the selection moved one stud towards it (into the gap, not right up to it): it stays
  assert.deepEqual(placePad(box(310, 250, 415, 330), pad, view, { previous }), previous);
  assert.notDeepEqual(placePad(box(320, 250, 419, 330), pad, view, { previous }), previous);
  // the selection reached it: it moves away
  assert.notDeepEqual(placePad(box(340, 250, 440, 330), pad, view, { previous }), previous);
  // a finger is on it: it stays even then
  assert.deepEqual(placePad(box(340, 250, 440, 330), pad, view, { previous, hold: true }), previous);
  // a previous place now under a bar or outside the view is given up
  assert.notDeepEqual(placePad(box(300, 250, 400, 330), pad, view, { previous, avoid: [box(500, 0, 800, 600)] }), previous);
  assert.notDeepEqual(placePad(box(300, 250, 400, 330), pad, box(0, 0, 560, 600), { previous }), previous);
});

test('the pad leaves every other part a place to tap it, docked away from the selection when it must (#237)', () => {
  const view = box(0, 0, 400, 600);
  const pad = { width: 120, height: 120 };
  const sel = box(150, 250, 250, 330);
  const spot = (x, y) => box(x - 12, y - 12, x + 12, y + 12);
  const area = (p) => box(p.left, p.top, p.left + 120, p.top + 120);
  // nothing in the way: beside the selection, as without parts
  assert.deepEqual(placePad(sel, pad, view, { spots: [] }), { left: 250 + HANDLE_GAP, top: 230 });
  // a part right of it, one left of it: above or below, where neither is covered
  const sides = [[spot(320, 290)], [spot(80, 290)]];
  const off = placePad(sel, pad, view, { spots: sides, strict: true });
  assert.deepEqual(coverOf([area(off)], sides), { blocked: 0, covered: 0 });
  assert.ok(off.top + 120 <= 250 || off.top >= 330, 'above or below');
  // parts with a spot everywhere near the selection: the pad covers one of a part's places, not all of them
  const busy = [[spot(320, 290), spot(380, 580)], [spot(80, 290), spot(20, 580)], [spot(200, 180), spot(200, 420)]];
  const fair = placePad(sel, pad, view, { spots: busy, strict: true });
  assert.equal(coverOf([area(fair)], busy).blocked, 0);
  // no place leaves every part a place: strict gives none, otherwise the place that blocks the fewest
  const full = [[box(0, 0, 400, 240)], [box(0, 340, 400, 600)], [box(0, 0, 140, 600)], [box(260, 0, 400, 600)]];
  assert.equal(placePad(sel, pad, view, { spots: full, strict: true }), null);
  const least = placePad(sel, pad, view, { spots: full });
  assert.equal(coverOf([area(least)], full).blocked, 1); // one band, not a corner over two
  // a pad kept from before is given up when it now blocks a part; kept while it does not
  const previous = { left: 262, top: 230 };
  assert.deepEqual(placePad(sel, pad, view, { spots: [[spot(400, 600)]], previous }), previous);
  assert.notDeepEqual(placePad(sel, pad, view, { spots: [[spot(320, 290)]], previous }), previous);
  // a big model: a coarser grid, still clear of every part's place
  const many = Array.from({ length: 70 }, (_, i) => [spot(20 + (i % 10) * 4, 20 + Math.floor(i / 10) * 4)]);
  assert.equal(coverOf([area(placePad(box(150, 0, 250, 600), pad, view, { spots: many, strict: true }))], many).blocked, 0);
  // the shapes, the 3 × 3 first, two columns last (a phone held sideways)
  assert.deepEqual([...SHAPES], ['square', 'wide', 'tall']);
});

test('Turn has an icon for each thing it does, and the angle is a short number (#212)', () => {
  assert.deepEqual(Object.keys(TURN_ICONS).sort(), ['bend', 'roll', 'swing', 'swivel', 'turn']);
  assert.equal(new Set(Object.values(TURN_ICONS)).size, 5);
  assert.equal(angleText(90), '90°');
  assert.equal(angleText(-22.5), '-22.5°');
  assert.equal(angleText(0), '0°');
  assert.equal(angleText(-0), '0°');
  assert.ok(REPEAT_MS >= 100 && REPEAT_MS <= 400);
});
