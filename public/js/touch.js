// Touch editing (#132): the numbers and the plain decisions behind the touch gestures, apart from
// the editor so they can grow and be tested on their own. The editor (editor.js) feeds them what
// the finger did; the context bar (context-bar.js) is placed with placeBar().
//
// The rules: a tap selects; a finger only moves a part after it travelled TAP_SLOP px on a part that
// was already selected; anywhere else a one-finger drag turns the camera (or, with "Select more" on,
// draws a selection box on empty space). Holding a finger LONG_PRESS_MS on a part adds it to the
// selection. A tap that misses every part still finds one within PICK_RADIUS px (small parts).
//
// #136: a tap while placing puts the part where the finger is (on a top face it stacks, on a side
// face it goes next to that face). A dragged part keeps the offset to where the finger took it. Two
// fingers moving together pan, a pinch zooms, a twist turns the view. A double-tap on a part zooms to it.
// #211: placing and turning the view are separate. While placing, one finger only aims: the ghost
// shows at the finger as soon as it comes down, follows it, and lifting puts the part there; sliding
// off the view or a second finger takes the aim back. The view turns with two fingers or the view's
// turn knob. A palette tile dragged sideways (or held a moment, then dragged) aims the same way.

export const TAP_SLOP = 10; // px a finger may wander and still be a tap
export const LONG_PRESS_MS = 500;
export const LATE_MS = 50; // a hold timer that fires later than this was held up by a busy page (#200, #206)
export const PICK_RADIUS = 24; // px around the finger that still hit a part

/** True when the finger went further than `slop` px from where it came down. */
export const travelled = (from, to, slop = TAP_SLOP) => Math.hypot(to.x - from.x, to.y - from.y) > slop;

/** Distance in px from point p to a screen rectangle { left, top, right, bottom } (0 inside it). */
export function rectDistance(p, r) {
  const dx = Math.max(r.left - p.x, 0, p.x - r.right);
  const dy = Math.max(r.top - p.y, 0, p.y - r.bottom);
  return Math.hypot(dx, dy);
}

/**
 * True when point p lies on one of the screen rectangles (#151): the signs and status lines over the
 * view. A tap there must not fall through to the view and place or move a part.
 */
export const onAny = (p, rects) => rects.some((r) => r && p.x >= r.left && p.x <= r.right && p.y >= r.top && p.y <= r.bottom);

/**
 * The hit-test tolerance, in one place: the id of the candidate ({ id, rect }) nearest to p within
 * `radius` px, or null when none is that close.
 */
export function nearestWithin(p, candidates, radius = PICK_RADIUS) {
  let best = null;
  let bestDistance = Infinity;
  for (const c of candidates) {
    const d = rectDistance(p, c.rect);
    if (d <= radius && d < bestDistance) {
      best = c.id;
      bestDistance = d;
    }
  }
  return best;
}

/**
 * What a finger that comes down in select mode may do when it moves: 'part' (drag the selection,
 * only when the part is already selected), 'box' (a selection box, only on empty space with
 * "Select more" on) or 'camera' (everything else: the view turns, nothing moves).
 */
export function pressKind({ hit, selected, more }) {
  if (hit) return selected ? 'part' : 'camera';
  return more ? 'box' : 'camera';
}

/**
 * What a tap does: 'select' the part, 'toggle' it in or out of the selection ("Select more"),
 * 'keep' the selection (a tap on a selected part), 'clear' the selection (a tap on empty space)
 * or 'none' (nothing selected and nothing hit, or empty space while selecting more).
 */
export function tapAction({ hit, selected, more, any }) {
  if (hit) return more ? 'toggle' : selected ? 'keep' : 'select';
  return !more && any ? 'clear' : 'none';
}

const intersects = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
const overlap = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
const grow = (r, by) => ({ left: r.left - by, top: r.top - by, right: r.right + by, bottom: r.bottom + by });

/**
 * How controls at `rects` leave the other parts tappable (#237): `spots` holds, for each part, the
 * places a finger takes it at (rects). `blocked`: the parts with every place covered (they cannot be
 * tapped at all); `covered`: the places covered.
 */
export function coverOf(rects, spots = []) {
  let blocked = 0;
  let covered = 0;
  for (const part of spots) {
    const hit = part.filter((s) => rects.some((r) => intersects(r, s))).length;
    covered += hit;
    if (part.length && hit === part.length) blocked += 1;
  }
  return { blocked, covered };
}

/**
 * Where a bar of `size` { width, height } goes next to `anchor` (the selection on screen), inside
 * `area` { width, height } (all in the area's coordinates). The rects in `avoid` (the view's other
 * bars and buttons) are never covered when there is any place that leaves them free (#215): the bars
 * never overlap. In this order it takes the first place that is free:
 * 1. clear of the selection and of a ring of `room` px around it (the selection's handles, #212):
 *    above it, else below it, else the row nearest to it; centred on it, else moved sideways;
 * 2. the same, but on the ring (only the selection itself stays free);
 * 3. over the selection (a small view), at the bottom or the row farthest from its middle;
 * 4. nowhere free: the place that covers the least of the other bars.
 * The other parts stay tappable (#237): with `spots` (per part, the places a finger takes it at,
 * coverOf) steps 1 and 2 first look for a place that covers none of those places, then for one that
 * leaves every part at least one, and only then for one over the parts; `strict`: null instead.
 */
export function placeBar(anchor, size, area, avoid = [], gap = 12, margin = 8, { room = 0, spots = [], strict = false } = {}) {
  const maxLeft = Math.max(margin, area.width - size.width - margin);
  const maxTop = Math.max(margin, area.height - size.height - margin);
  const clamp = (v, max) => Math.min(Math.max(v, margin), max);
  const centre = clamp((anchor.left + anchor.right) / 2 - size.width / 2, maxLeft);
  const lefts = [centre];
  for (let x = margin; x <= maxLeft; x += 8) if (x !== centre) lefts.push(x);
  lefts.sort((a, b) => Math.abs(a - centre) - Math.abs(b - centre));
  const middle = (anchor.top + anchor.bottom) / 2;
  const scan = [];
  for (let y = margin; y <= maxTop; y += 8) scan.push(y);
  scan.sort((a, b) => Math.abs(a + size.height / 2 - middle) - Math.abs(b + size.height / 2 - middle));
  const box = (left, top) => ({ left, top, right: left + size.width, bottom: top + size.height });
  const find = (keep, tops, ok = () => true) => {
    for (const left of lefts) {
      for (const wanted of tops) {
        const top = clamp(wanted, maxTop);
        if (!keep.some((a) => intersects(box(left, top), a)) && ok(box(left, top))) return { left, top };
      }
    }
    return null;
  };
  const tappable = (b) => coverOf([b], spots).blocked === 0;
  const levels = spots.length ? [{ keep: spots.flat() }, { keep: [], ok: tappable }] : [{ keep: [] }];
  for (const { keep, ok } of levels) {
    for (const by of [...new Set([room, 0])]) {
      const ring = grow(anchor, by);
      const at = find([ring, ...avoid, ...keep], [ring.top - gap - size.height, ring.bottom + gap, ...scan], ok);
      if (at) return at;
    }
  }
  if (strict && spots.length) return null;
  // over the parts: where it blocks the fewest of them, then covers the fewest places (#237)
  for (const by of spots.length ? [...new Set([room, 0])] : []) {
    const ring = grow(anchor, by);
    let best = null;
    for (const left of lefts) {
      for (const wanted of [ring.top - gap - size.height, ring.bottom + gap, ...scan]) {
        const top = clamp(wanted, maxTop);
        if ([ring, ...avoid].some((a) => intersects(box(left, top), a))) continue;
        const { blocked, covered } = coverOf([box(left, top)], spots);
        if (!best || blocked < best.blocked || (blocked === best.blocked && covered < best.covered)) best = { left, top, blocked, covered };
      }
    }
    if (best) return { left: best.left, top: best.top };
  }
  // over the selection: at the bottom, else as far from its middle as it can (#237: the middle, where a
  // finger takes the part and the eye finds it, stays free)
  const over = find(avoid, [maxTop, ...[...scan].reverse()]);
  if (over) return over;
  let best = { left: centre, top: maxTop };
  let least = Infinity;
  for (const top of [maxTop, ...scan]) {
    const covered = avoid.reduce((sum, a) => sum + overlap(box(centre, top), a), 0);
    if (covered < least) [best, least] = [{ left: centre, top }, covered];
  }
  return best;
}

// ---- #136: placing at the finger, the grab offset and the camera gestures ----

export const DOUBLE_TAP_MS = 350;
export const TWIST_START = 0.2; // rad two fingers must turn together before the view turns with them

// #213: a part being dragged (placed by a moving finger or from a tile, or a selected part moved) floats
// LIFT_LDU above where it lands, with a stem down to a shadow on its footprint: the finger stays on the
// landing spot (no px lift that drifts studs away in depth), and the floating part is above the finger.
export const LIFT_LDU = 30; // 1.5 studs

// #240: a quick one-finger swipe across the view while placing (the old way to turn it) places nothing. A
// person who aims slows down and looks at the ghost before lifting; a swipe lifts on the move.
export const SWIPE_PX = 96; // px between where the finger came down and where it lifted
export const SWIPE_MS = 1200; // ms from down to lift at most
export const SWIPE_REST_MS = 200; // ms the finger rested before the lift: less is a swipe

/**
 * True when an aiming finger's stroke was a swipe (#240): it lifted `far` px from where it came down, `ms`
 * after it came down and only `rest` ms after it last moved.
 */
export const swipedAcross = ({ far, ms, rest }) => far >= SWIPE_PX && ms < SWIPE_MS && rest < SWIPE_REST_MS;

export const VIEW_TURN = Math.PI / 8; // rad a tap on the view's turn knob turns the view (#211)
export const PICKUP_MS = 250; // ms a finger held on a palette tile before a drag in any direction picks it up (#211)

/**
 * What a finger (or the mouse) that came down on a palette tile does when it moved by (dx, dy) px
 * after `held` ms (#211): 'wait' within the slop; 'pick' (the part comes along into the view) for the
 * mouse, a sideways drag or a drag after PICKUP_MS; else 'scroll' (the list scrolls, as a swipe up
 * or down on it always did).
 */
export function pickUp({ dx, dy, held, mouse = false }) {
  if (!travelled({ x: 0, y: 0 }, { x: dx, y: dy })) return 'wait';
  return mouse || held >= PICKUP_MS || Math.abs(dx) > Math.abs(dy) ? 'pick' : 'scroll';
}

/** The view's turn for a one-finger move of (dx, dy) px on a view `height` px tall (as OrbitControls does). */
export const orbitBy = (dx, dy, height) => ({ left: (2 * Math.PI * dx) / height, up: (2 * Math.PI * dy) / height });

/**
 * What two fingers did between two moments ([a, b] before, [a, b] now): `pan` the move of their
 * middle in px, `scale` how much further apart they are (> 1: spread, zoom in) and `twist` how far
 * they turned together, in radians (screen coordinates: clockwise is positive).
 */
export function twoFingers([a0, b0], [a1, b1]) {
  const pan = { x: (a1.x + b1.x - a0.x - b0.x) / 2, y: (a1.y + b1.y - a0.y - b0.y) / 2 };
  const before = Math.hypot(b0.x - a0.x, b0.y - a0.y);
  const now = Math.hypot(b1.x - a1.x, b1.y - a1.y);
  let twist = Math.atan2(b1.y - a1.y, b1.x - a1.x) - Math.atan2(b0.y - a0.y, b0.x - a0.x);
  if (twist > Math.PI) twist -= 2 * Math.PI;
  if (twist < -Math.PI) twist += 2 * Math.PI;
  return { pan, scale: before > 0 && now > 0 ? now / before : 1, twist };
}

/** True when tap `now` ({ id, x, y, t }) is the second tap of a double-tap on the same part after `before`. */
export function isDoubleTap(before, now) {
  return !!before && before.id !== null && before.id === now.id && now.t - before.t <= DOUBLE_TAP_MS
    && !travelled(before, now, PICK_RADIUS);
}

/**
 * Where a part goes when a finger taps the side face of a part (`normal` the face's outward
 * direction, LDraw axes; `point` where the finger hit it; `bottom` the LDraw y the tapped part stands
 * on): right next to that face, on the same level, for a part whose footprint is `foot` { w, d }
 * studs. Null for a top face (the part then stacks on it as usual).
 */
export function sideTarget({ point, normal, bottom }, foot, stud = 20) {
  if (Math.abs(normal.y) > 0.5) return null;
  const alongX = Math.abs(normal.x) >= Math.abs(normal.z);
  const out = (axis, studs) => point[axis] + Math.sign(normal[axis]) * (studs * stud) / 2;
  return { x: alongX ? out('x', foot.w) : point.x, z: alongX ? point.z : out('z', foot.d), surface: bottom };
}

// ---- #174: picking by the part's shape, within the finger's tolerance, and cycling ----

/**
 * Points around p on rings every `step` px out to `radius` px, `count` per ring, nearest rings first:
 * where rays are cast when none hit a part right under the finger, so the part whose surface is
 * nearest to the finger wins (not the one whose box is nearest).
 */
export function ringPoints(p, radius = PICK_RADIUS, step = 8, count = 8) {
  const out = [];
  for (let r = step; r <= radius; r += step) {
    for (let i = 0; i < count; i += 1) {
      const a = (2 * Math.PI * i) / count;
      out.push({ x: p.x + r * Math.cos(a), y: p.y + r * Math.sin(a) });
    }
  }
  return out;
}

/** True when tap `now` ({ x, y }) is on the same spot as the tap before (a second tap there cycles). */
export const sameSpot = (before, now) => !!before && !travelled(before, now);

/**
 * The part a second tap on the same spot selects: the one after `current` in `under` (the parts
 * under the finger, nearest first), round again after the last; null when there is nothing else.
 */
export function nextUnder(under, current) {
  const i = under.indexOf(current);
  if (i < 0 || under.length < 2) return null;
  return under[(i + 1) % under.length];
}

/**
 * Runs `fn` once the input that is waiting has been handled (#233): after the next frame's start, where
 * the browser hands out queued pointer events, and one task more. Without frames (node), at once.
 */
export function afterInput(fn, later = setTimeout) {
  if (typeof globalThis.requestAnimationFrame !== 'function') {
    fn();
    return;
  }
  globalThis.requestAnimationFrame(() => later(fn, 0));
}

/**
 * Calls `fn` once a finger was held `ms` (a long press) and returns the function that cancels it.
 * A timer that fires late (the page was busy: a part loading, a picture drawing) may run before
 * the finger's lift or move that is already waiting to be handled, and a quick tap would become a
 * long press (#200, #206). So a late timer waits once more, briefly: only a tick that comes on time
 * decides. And even a tick on time decides only after the input already waiting was handled (#233):
 * a press and its moves can wait in the queue behind a busy page while the timer fires on time; the
 * moves then end the press and cancel it first.
 */
export function holdTimer(fn, ms = LONG_PRESS_MS, { now = () => performance.now(), later = setTimeout, cancel = clearTimeout, settle = (f) => afterInput(f, later) } = {}) {
  let id = 0;
  let stopped = false;
  const arm = (delay) => {
    const due = now() + delay;
    id = later(() => (now() - due > LATE_MS ? arm(LATE_MS) : settle(() => { if (!stopped) fn(); })), delay);
  };
  arm(ms);
  return () => {
    stopped = true;
    cancel(id);
  };
}
