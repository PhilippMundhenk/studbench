// Touch editing (#132): the numbers and the plain decisions behind the touch gestures, apart from
// the editor so they can grow and be tested on their own. The editor (editor.js) feeds them what
// the finger did; the context bar (context-bar.js) is placed with placeBar().
//
// The rules: a tap selects; a finger only moves a part after it travelled TAP_SLOP px on a part that
// was already selected; anywhere else a one-finger drag turns the camera (or, with "Select more" on,
// draws a selection box on empty space). Holding a finger LONG_PRESS_MS on a part adds it to the
// selection. A tap that misses every part still finds one within PICK_RADIUS px (small parts).

export const TAP_SLOP = 10; // px a finger may wander and still be a tap
export const LONG_PRESS_MS = 500;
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

/**
 * A bar of `size` centred on `anchor`, kept inside `area`: the floating Undo goes right where the
 * deleted parts were, a spot that is empty now, so it covers no other part.
 */
export function centreBar(anchor, size, area, margin = 8) {
  const clamp = (v, max) => Math.min(Math.max(v, margin), Math.max(margin, max));
  return {
    left: clamp((anchor.left + anchor.right) / 2 - size.width / 2, area.width - size.width - margin),
    top: clamp((anchor.top + anchor.bottom) / 2 - size.height / 2, area.height - size.height - margin),
  };
}

const intersects = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

/**
 * Where a bar of `size` { width, height } goes next to `anchor` (the selection on screen), inside
 * `area` { width, height }, without covering any rect in `avoid` nor the selection (all in the area's coordinates):
 * above the selection, else below it, else the free place nearest to it, else at the bottom.
 */
export function placeBar(anchor, size, area, avoid = [], gap = 12, margin = 8) {
  const maxLeft = Math.max(margin, area.width - size.width - margin);
  const maxTop = Math.max(margin, area.height - size.height - margin);
  const clamp = (v, max) => Math.min(Math.max(v, margin), max);
  const left = clamp((anchor.left + anchor.right) / 2 - size.width / 2, maxLeft);
  const middle = (anchor.top + anchor.bottom) / 2;
  const scan = [];
  for (let y = margin; y <= maxTop; y += 8) scan.push(y);
  scan.sort((a, b) => Math.abs(a + size.height / 2 - middle) - Math.abs(b + size.height / 2 - middle));
  for (const wanted of [anchor.top - gap - size.height, anchor.bottom + gap, ...scan]) {
    const top = clamp(wanted, maxTop);
    const rect = { left, top, right: left + size.width, bottom: top + size.height };
    if (![anchor, ...avoid].some((a) => intersects(rect, a))) return { left, top };
  }
  return { left, top: maxTop };
}
