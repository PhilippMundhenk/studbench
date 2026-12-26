// Handles on the selection (#212): big buttons right next to the selected parts that move them one
// stud along the plate, one level up or down, turn them and tip them over, without a drag under the
// finger. A component like the context bar (context-bar.js): the editor says what is selected, where
// it is on the screen and which way the plate's axes run; the handles place themselves and call back.
//
// - Four ground arrows: "left" is the screen's left, as the view looks now. Each arrow points along the
//   plate's axis it moves on (the icon turns with the view), so it says where the part goes.
// - Up and down: one level (the part's own height). Down lands on what is below.
// - Turn: its icon and the arc behind it say what Turn does for this part (turn, bend a hinge, swing a
//   door, swivel on a turntable or ball; roll on a side stud while placing) and the angle it is at.
// - Tip: a picture of a brick tipping over. Grown-ups also get "…" (Mirror, Group, Ungroup).
// Each tap is one step (one undo step); a finger held on an arrow repeats it. While a finger is on a
// handle they stay where they are, so a held arrow never slides away from under the finger.
// The rules (which arrow moves which way, where the pad goes) are pure functions, tested in node.
import { coverOf, holdTimer, LONG_PRESS_MS } from './touch.js';
import { angleText } from './snap-feedback.js';

export const REPEAT_MS = 180; // a held arrow steps this often after the long press
export const HANDLE_GAP = 12; // px between the selection and the handles
export const FINGER = 24; // px around the finger the handles keep free (half a fingertip)

const intersects = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
// lexicographic order of two costs [a0, a1, …]: true when `a` comes first
const before = (a, b) => { const k = a.findIndex((v, i) => v !== b[i]); return k >= 0 && a[k] < b[k]; };
const grow = (r, by) => ({ left: r.left - by, top: r.top - by, right: r.right + by, bottom: r.bottom + by });

/**
 * Which way the four ground arrows move, as the view looks now: `x` and `z` are the screen vectors
 * ({ x, y } px, y down) of one stud along the model's +X and +Z axes. "right" is the axis direction
 * that points most to the screen's right, "away" the one of the other axis that points most up the
 * screen (into the view). Each is [dx, dz] in studs, with `angle`, the direction on the screen in
 * degrees (0 = right, 90 = down) for the arrow's icon.
 */
export function groundSteps(x, z) {
  const unit = (v) => { const n = Math.hypot(v.x, v.y) || 1; return { x: v.x / n, y: v.y / n }; };
  const axes = [{ step: [1, 0], v: unit(x) }, { step: [0, 1], v: unit(z) }];
  const options = axes.flatMap((a) => [a, { step: [-a.step[0], -a.step[1]], v: { x: -a.v.x, y: -a.v.y } }]);
  const right = options.reduce((best, o) => (o.v.x > best.v.x ? o : best));
  const rest = options.filter((o) => (o.step[0] === 0) === (right.step[0] !== 0)); // the other axis
  const away = rest.reduce((best, o) => (o.v.y < best.v.y ? o : best));
  const angle = (v) => Math.round((Math.atan2(v.y, v.x) * 180) / Math.PI);
  const opposite = (o) => ({ step: [-o.step[0] + 0, -o.step[1] + 0], angle: angle({ x: -o.v.x, y: -o.v.y }) });
  const as = (o) => ({ step: [o.step[0] + 0, o.step[1] + 0], angle: angle(o.v) });
  return { right: as(right), left: opposite(right), away: as(away), toward: opposite(away) };
}

/**
 * Where the handles' pad of `size` { width, height } goes next to `anchor` (the selection's rect), all
 * in the view's coordinates: inside `bounds` (the visible view) less `margin`, never over the selection
 * (with `gap` around it), any rect in `avoid` (the view's buttons, the bars) nor the finger (`finger`,
 * a point or null). `previous` ({ left, top }) is kept while it is still free, so the pad does not
 * jump with each step; `hold` keeps it even when it is not (a finger is on it). `prefer`: tiers of
 * rects it keeps clear of when it can, the first tier first (the other parts, then their middles). Beside the selection
 * first (right, left), then above and below, then the free place nearest to it; null when there is none.
 * `spots` (#237): for each other part the places a finger takes it at. With them the pad goes where it
 * covers the fewest of those places, beside the selection when that is as good, anywhere in the view
 * otherwise (docked at an edge, say); `strict` only where every part keeps at least one place free.
 */
export function placePad(anchor, size, bounds, { avoid = [], prefer = [], spots = null, strict = false, finger = null, previous = null, hold = false, gap = HANDLE_GAP, margin = 8 } = {}) {
  if (hold && previous) return previous;
  // rather not over the other parts (a tap meant for one would hit a handle), where there is room:
  // each tier of rects in turn (the parts, then the spots a finger takes them at), then none
  for (let i = 0; i < prefer.length; i += 1) {
    const clear = placePad(anchor, size, bounds, { avoid: [...avoid, ...prefer[i]], finger, previous, gap, margin });
    if (clear) return clear;
  }
  const lo = { x: bounds.left + margin, y: bounds.top + margin };
  const hi = { x: bounds.right - margin - size.width, y: bounds.bottom - margin - size.height };
  if (hi.x < lo.x || hi.y < lo.y) return null;
  const others = [...avoid, ...(finger ? [{ left: finger.x - FINGER, top: finger.y - FINGER, right: finger.x + FINGER, bottom: finger.y + FINGER }] : [])];
  const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
  const fits = (p, keepOff) => p.left >= lo.x - 0.5 && p.left <= hi.x + 0.5 && p.top >= lo.y - 0.5 && p.top <= hi.y + 0.5
    && !keepOff.some((r) => intersects({ left: p.left, top: p.top, right: p.left + size.width, bottom: p.top + size.height }, r));
  const free = (p) => fits(p, [grow(anchor, gap - 1), ...others]);
  const rect = (p) => ({ left: p.left, top: p.top, right: p.left + size.width, bottom: p.top + size.height });
  // each part's places with the box round them, so a pad far from a part skips it at once
  const parts = (spots ?? []).filter((list) => list.length).map((list) => ({ list, box: list.reduce((a, b) => ({
    left: Math.min(a.left, b.left), top: Math.min(a.top, b.top), right: Math.max(a.right, b.right), bottom: Math.max(a.bottom, b.bottom) })) }));
  const cover = (p) => { const r = rect(p); return coverOf([r], parts.filter((q) => intersects(r, q.box)).map((q) => q.list)); };
  // the pad stays while the selection does not reach it (a step towards it may eat most of the gap)
  // and, while it keeps clear of the parts, does not block one it left free
  if (previous && fits(previous, [grow(anchor, 2), ...others]) && (!spots || !cover(previous).blocked)) return previous;
  const midY = clamp((anchor.top + anchor.bottom) / 2 - size.height / 2, lo.y, hi.y);
  const midX = clamp((anchor.left + anchor.right) / 2 - size.width / 2, lo.x, hi.x);
  // beside it: level with its middle, its top or its bottom; above or below it: its middle, left or right
  const tops = [midY, clamp(anchor.top, lo.y, hi.y), clamp(anchor.bottom - size.height, lo.y, hi.y)];
  const lefts = [midX, clamp(anchor.left, lo.x, hi.x), clamp(anchor.right - size.width, lo.x, hi.x)];
  const near = [
    ...tops.map((top) => ({ left: anchor.right + gap, top })),
    ...tops.map((top) => ({ left: anchor.left - gap - size.width, top })),
    ...lefts.map((left) => ({ left, top: anchor.top - gap - size.height })),
    ...lefts.map((left) => ({ left, top: anchor.bottom + gap })),
  ].filter((p) => p.left >= lo.x - 0.5 && p.left <= hi.x + 0.5 && p.top >= lo.y - 0.5 && p.top <= hi.y + 0.5);
  const first = spots ? null : near.find(free);
  if (first) return first;
  // the free place nearest to the selection's middle, on an 8 px grid; with `spots` the one over the
  // fewest places a part is tapped at (beside the selection first when it is as good)
  const cx = (anchor.left + anchor.right) / 2;
  const cy = (anchor.top + anchor.bottom) / 2;
  const grid = [];
  const step = parts.length > 60 ? 16 : 8; // a big model: a coarser grid, so it stays quick
  for (let top = lo.y; top <= hi.y + 0.5; top += step) for (let left = lo.x; left <= hi.x + 0.5; left += step) grid.push({ left, top });
  let best = null;
  for (const [i, p] of [...(spots ? near : []), ...grid].entries()) {
    if (!free(p)) continue;
    const { blocked, covered } = cover(p);
    if (strict && blocked) continue;
    const d = i < (spots ? near.length : 0) ? i : near.length + Math.hypot(p.left + size.width / 2 - cx, p.top + size.height / 2 - cy);
    const cost = [blocked, covered, d];
    if (!best || before(cost, best.cost)) best = { p, cost };
  }
  return best && { left: best.p.left, top: best.p.top };
}

/** The pad's shapes, the first first (#237): 3 × 3, two rows, two columns. */
export const SHAPES = Object.freeze(['square', 'wide', 'tall']);

/** The icon for each thing Turn does (#212): turn, bend a hinge, swing a door, swivel, roll on a side stud. */
export const TURN_ICONS = Object.freeze({ turn: 'rotate-cw', bend: 'spline', swing: 'door-open', swivel: 'iteration-cw', roll: 'rotate-3d' });

// an angle as Turn's angle sign shows it (#214): to a tenth of a degree, "°" after it
export { angleText };

/**
 * The handles. `labels` maps each handle's id to { label, title }; `run(id)` does a step and returns
 * true when it did something; `avoid()` gives the elements the pad must not cover; `menu` the "…"
 * actions [{ id, icon, label, run }]. show({ anchor, bounds, steps, turn, tip, finger, clear }) shows
 * the pad (false when there is no room); hide(); rect() its rect in the view's coordinates, or null.
 */
export function createHandles(area, { label, labels, run, avoid = () => [], menu = [] }) {
  const doc = area.ownerDocument;
  const pad = doc.createElement('div');
  pad.className = 'handles touch-handles'; // touch-handles: the name the touch bars (#215) keep clear of
  pad.id = 'handles';
  pad.setAttribute('role', 'toolbar');
  pad.setAttribute('aria-label', label);
  pad.hidden = true;
  const buttons = new Map();
  const icon = (name, extra = '') => {
    const span = doc.createElement('span');
    span.className = `icon${extra}`;
    span.dataset.icon = name;
    span.setAttribute('aria-hidden', 'true');
    return span;
  };
  const REPEATS = new Set(['left', 'right', 'away', 'toward', 'up', 'down']);
  for (const id of ['up', 'away', 'turn', 'left', 'more', 'right', 'down', 'toward', 'tip']) {
    const b = doc.createElement('button');
    b.type = 'button';
    b.className = 'handle';
    b.dataset.handle = id;
    b.setAttribute('aria-label', labels[id].label);
    b.title = labels[id].title;
    const ground = ['left', 'right', 'away', 'toward'].includes(id);
    b.append(icon(ground ? 'arrow-big-right' : { up: 'chevrons-up', down: 'chevrons-down', turn: TURN_ICONS.turn, tip: 'tip-over', more: 'ellipsis' }[id]));
    if (id === 'turn') {
      const badge = doc.createElement('span');
      badge.className = 'handle-angle';
      badge.setAttribute('aria-hidden', 'true');
      b.append(badge);
    }
    if (id === 'more') {
      b.classList.add('adult-only');
      b.setAttribute('aria-expanded', 'false');
      b.setAttribute('aria-controls', 'handles-menu');
    }
    buttons.set(id, b);
    pad.append(b);
  }
  // "…": the grown-ups' other actions on the selection
  const list = doc.createElement('div');
  list.className = 'handles-menu';
  list.id = 'handles-menu';
  list.setAttribute('role', 'group');
  list.setAttribute('aria-label', labels.more.label);
  list.hidden = true;
  for (const item of menu) {
    const b = doc.createElement('button');
    b.type = 'button';
    b.className = 'handles-menu-item';
    b.dataset.action = item.id;
    b.append(icon(item.icon));
    const text = doc.createElement('span');
    text.textContent = item.label;
    b.append(text);
    b.addEventListener('click', () => { closeMenu(); item.run(); });
    list.append(b);
  }
  area.append(pad, list);

  let where = null; // { left, top } of the pad now
  let held = null; // the handle a finger (or the mouse) is on: { id, stop, repeated }
  const more = buttons.get('more');
  function closeMenu() {
    list.hidden = true;
    more.setAttribute('aria-expanded', 'false');
  }
  function openMenu() {
    list.hidden = false;
    more.setAttribute('aria-expanded', 'true');
    const r = more.getBoundingClientRect();
    const a = area.getBoundingClientRect();
    const w = list.offsetWidth;
    const h = list.offsetHeight;
    // beside the pad on the side with room, inside the view
    const right = r.right - a.left + w + 8 <= area.clientWidth;
    list.style.left = `${Math.round(right ? where.left + pad.offsetWidth + 8 : Math.max(8, where.left - w - 8))}px`;
    list.style.top = `${Math.round(Math.min(Math.max(8, r.top - a.top + r.height / 2 - h / 2), Math.max(8, area.clientHeight - h - 8)))}px`;
  }
  more.addEventListener('click', () => (list.hidden ? openMenu() : closeMenu()));
  doc.addEventListener('pointerdown', (event) => {
    if (!list.hidden && !list.contains(event.target) && !more.contains(event.target)) closeMenu();
  }, true);
  doc.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !list.hidden) {
      event.stopImmediatePropagation(); // Esc closes the menu only, the selection stays
      closeMenu();
      more.focus();
    }
  });

  // a finger (or the mouse) on a handle: the pad stays where it is; on an arrow, held, it repeats
  let down = false;
  pad.addEventListener('pointerdown', () => { down = true; });
  for (const type of ['pointerup', 'pointercancel']) doc.addEventListener(type, () => { down = false; }, true);
  for (const [id, b] of buttons) {
    if (id === 'more') continue;
    b.addEventListener('click', () => {
      const swallow = held?.id === id && held.repeated; // the lift after a held arrow is no extra step
      held = null;
      if (!swallow) run(id);
    });
    if (!REPEATS.has(id)) continue;
    b.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      held?.stop();
      const press = { id, repeated: false, timer: 0 };
      const cancel = holdTimer(() => {
        press.repeated = true;
        const again = () => { if (held === press && run(id)) press.timer = setTimeout(again, REPEAT_MS); };
        again();
      }, LONG_PRESS_MS);
      press.stop = () => { cancel(); clearTimeout(press.timer); };
      held = press;
    });
    // the lift ends the repeat; the click that follows it is swallowed when it repeated
    b.addEventListener('pointerup', () => held?.stop());
    for (const type of ['pointercancel', 'pointerleave']) {
      b.addEventListener(type, () => {
        if (held?.id !== id) return;
        held.stop();
        if (type === 'pointercancel' || !held.repeated) held = null;
      });
    }
    b.addEventListener('contextmenu', (event) => event.preventDefault()); // a long press is a repeat, not a menu
  }

  /** The rect of an element in the area's coordinates. */
  const inArea = (r, a) => ({ left: r.left - a.left, top: r.top - a.top, right: r.right - a.left, bottom: r.bottom - a.top });

  return {
    element: pad,
    menu: list,
    buttons,
    /**
     * Shows the handles next to `anchor`: `steps` from groundSteps(), `turn` { kind, angle } (angle
     * null: none to show), `tip` whether Tip can act, `finger` the last finger's point (view coordinates).
     */
    show({ anchor, bounds, steps, turn, tip, finger = null, clear = [], prefer = [], spots = [], only = null }) {
      for (const dir of ['left', 'right', 'away', 'toward']) {
        const b = buttons.get(dir);
        b.dataset.dx = String(steps[dir].step[0]);
        b.dataset.dz = String(steps[dir].step[1]);
        b.firstChild.style.transform = `rotate(${steps[dir].angle}deg)`;
      }
      const t = buttons.get('turn');
      t.dataset.turn = turn.kind;
      t.firstChild.dataset.icon = TURN_ICONS[turn.kind];
      t.setAttribute('aria-label', turn.angle === null ? labels[`turn_${turn.kind}`].label : `${labels[`turn_${turn.kind}`].label} ${angleText(turn.angle)}`);
      t.title = turn.angle === null ? labels[`turn_${turn.kind}`].title : `${labels[`turn_${turn.kind}`].title} (${angleText(turn.angle)})`;
      const badge = t.lastChild;
      badge.hidden = turn.angle === null;
      badge.textContent = turn.angle === null ? '' : angleText(turn.angle);
      t.style.setProperty('--angle', `${turn.angle === null ? 0 : Math.abs(turn.angle) % 360}deg`); // a bend to either side: the arc's length
      t.dataset.angle = turn.angle === null ? '' : String(turn.angle);
      buttons.get('tip').hidden = !tip;
      const wasHidden = pad.hidden;
      const before = pad.dataset.shape;
      pad.hidden = false;
      const a = area.getBoundingClientRect();
      const rects = avoid().filter((el) => el && !el.hidden && el.getClientRects().length).map((el) => inArea(el.getBoundingClientRect(), a));
      // a 3 × 3 pad; where it does not fit (a phone, kids' 64 px), two rows like a keyboard's arrows, or
      // two columns at the view's edge (a phone held sideways, #237); clear of the other parts (then of
      // their middles) in any shape before over them in any. The shape shown stays first.
      const shapes = only ? [only] : [...new Set([...(!wasHidden && SHAPES.includes(before) ? [before] : []), ...SHAPES])];
      const sizes = Object.fromEntries(shapes.map((shape) => {
        pad.dataset.shape = shape;
        return [shape, { width: pad.offsetWidth, height: pad.offsetHeight }];
      }));
      // then (#237) where every other part keeps a place to tap it, then over the fewest such places
      const tiers = [...prefer.map((tier) => ({ tier })), ...(spots.length ? [{ spots, strict: true }] : []), { spots }];
      const tries = tiers.flatMap((t) => shapes.map((shape) => ({ ...t, shape })));
      for (const { tier = [], shape, ...scored } of tries) {
        pad.dataset.shape = shape;
        const same = !wasHidden && shape === before;
        const at = placePad(anchor, sizes[shape], bounds, { avoid: [...rects, ...clear, ...tier], ...scored, finger, previous: same ? where : null, hold: same && down });
        if (!at) continue;
        where = { left: Math.round(at.left), top: Math.round(at.top) };
        pad.style.left = `${where.left}px`;
        pad.style.top = `${where.top}px`;
        return true;
      }
      this.hide();
      return false;
    },
    hide() {
      pad.hidden = true;
      where = null;
      closeMenu();
    },
    /** The pad's rect in the view's coordinates, or null while it is hidden. */
    rect() {
      if (pad.hidden || !where) return null;
      return { left: where.left, top: where.top, right: where.left + pad.offsetWidth, bottom: where.top + pad.offsetHeight };
    },
  };
}
