// The floating bars of touch editing (#132), inside the 3D view so they work in any page layout:
// - the context bar next to the selected parts: big buttons (Turn, Delete, Copy, Paint, Select
//   more, Done) where the finger is; kids mode shows the icons only, at least 56 px, the bin red;
// - the Done button while placing: the visible way out of placing mode (kids: a pointing hand).
// A component: the editor says which buttons to show and where the selection is; the bar places
// itself (touch.js placeBar) so it never covers the selection, the ring around it that the
// selection's handles use (--handle-room on the view, #212) or the view's other bars (#215).
import { coverOf, placeBar } from './touch.js';

function button(item, className) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = className;
  b.dataset.action = item.id;
  if (item.kid) b.dataset.kid = item.kid;
  b.setAttribute('aria-label', item.label);
  b.title = item.title ?? item.label;
  if (item.toggle) b.setAttribute('aria-pressed', 'false');
  for (const icon of [item.icon, item.kidsIcon].filter(Boolean)) {
    const span = document.createElement('span');
    span.className = `icon${icon === item.kidsIcon ? ' kids-icon' : item.kidsIcon ? ' adult-icon' : ''}`;
    span.dataset.icon = icon;
    span.setAttribute('aria-hidden', 'true');
    b.append(span);
  }
  const text = document.createElement('span');
  text.className = 'touch-label';
  text.textContent = item.label;
  b.append(text);
  b.addEventListener('click', () => item.run());
  return b;
}

/** The room the selection's handles need around it: the view's --handle-room in px (0 when unset). */
export function handleRoom(area) {
  return parseFloat(getComputedStyle(area).getPropertyValue('--handle-room')) || 0;
}

export const MAX_ROW = 8; // buttons in the bar's one row at most; the rest wait behind "…" (#215)

/**
 * The context bar. items: [{ id, icon, kid, label, title, toggle, run }]; `avoid()` returns the
 * elements it must not cover. show(ids, anchor) shows those buttons next to anchor (a rect in the
 * area's coordinates; { clear: rects } more rects to keep free; { spots } the places the other parts are
 * tapped at, which it leaves free where it can, #237); hide(); pressed(id, on) for a toggle.
 * One row (#215): when the buttons do not fit the view's width (or MAX_ROW), the most important ones
 * by `rank` stay and the item `more` ("…") shows the rest; toggleMore() opens and closes them.
 */
export function createContextBar(area, items, { label, avoid, more = 'extra', rank = [] }) {
  const bar = document.createElement('div');
  bar.className = 'touch-bar';
  bar.id = 'touch-bar';
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', label);
  bar.hidden = true;
  const buttons = new Map(items.map((item) => [item.id, button(item, 'touch-button')]));
  bar.append(...buttons.values());
  area.append(bar);
  let open = false; // "…" is open: every button shows
  let last = null; // what show() was asked for last, to show again when "…" opens or closes

  const showOnly = (ids) => { for (const [id, b] of buttons) b.hidden = !ids.includes(id); };
  const displayed = () => [...buttons.values()].filter((b) => b.getClientRects().length); // kids mode hides some by CSS
  /** How many buttons fit in one row of the view's width. */
  function fit() {
    const first = displayed()[0];
    if (!first) return MAX_ROW;
    const style = getComputedStyle(bar);
    const gap = parseFloat(style.columnGap) || 0;
    const room = area.clientWidth - 16 - (bar.offsetWidth - bar.clientWidth) - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    return Math.min(MAX_ROW, Math.max(2, Math.floor((room + gap) / (first.offsetWidth + gap))));
  }

  /** Which of `ids` show: all when they fit or "…" is open, else the most important ones and "…". */
  function choose(ids, lines = 1) {
    bar.hidden = false;
    showOnly(ids);
    const wanted = ids.filter((id) => !buttons.get(id).hidden && buttons.get(id).getClientRects().length);
    const row = fit() * lines;
    if (wanted.length <= row) return open ? [...ids, more] : ids;
    if (open) return [...ids, more];
    const order = (id) => { const i = rank.indexOf(id); return i < 0 ? rank.length : i; };
    const keep = new Set([...wanted].sort((a, b) => order(a) - order(b)).slice(0, row - 1));
    return [...ids.filter((id) => keep.has(id)), more];
  }

  /**
   * The buttons in even rows, as few as fit the view's width (#215): a tight box covers less of the
   * view than a wide one with a half-empty second row.
   */
  function columns(extra = 0) {
    const count = displayed().length;
    if (!count) return 0;
    const row = fit();
    const rows = Math.min(count, Math.ceil(count / row) + extra);
    bar.style.gridTemplateColumns = `repeat(${Math.ceil(count / rows)}, auto)`;
    return rows;
  }

  function place(anchor, clear, spots) {
    const box = area.getBoundingClientRect();
    const rects = avoid().filter((el) => el && !el.hidden && el.getClientRects().length).map((el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left - box.left, top: r.top - box.top, right: r.right - box.left, bottom: r.bottom - box.top };
    });
    const where = (strict) => placeBar(anchor, { width: bar.offsetWidth, height: bar.offsetHeight }, { width: box.width, height: box.height }, [...rects, ...clear], undefined, undefined, { room: handleRoom(area), spots, strict });
    // the fewest rows that leave every other part a place to tap it (#237): one, else two, else three
    let at = null;
    if (spots.length) {
      for (let extra = 0, rows = 0; !at && extra < 3; extra += 1) {
        const now = columns(extra);
        if (now === rows) break; // no more rows to try
        rows = now;
        at = where(true);
      }
    }
    if (!at && spots.length) {
      // no shape leaves every part free: the one over the fewest parts, never over another bar or the selection if any is not
      const over = (r) => r.left < anchor.right && r.left + bar.offsetWidth > anchor.left && r.top < anchor.bottom && r.top + bar.offsetHeight > anchor.top;
      let best = null;
      for (let extra = 0, rows = 0; extra < 3; extra += 1) {
        const now = columns(extra);
        if (now === rows) break;
        rows = now;
        const p = where(false);
        const r = { left: p.left, top: p.top, right: p.left + bar.offsetWidth, bottom: p.top + bar.offsetHeight };
        const { blocked, covered } = coverOf([r], spots);
        const hits = [...rects, ...clear].some((a) => r.left < a.right && r.right > a.left && r.top < a.bottom && r.bottom > a.top);
        const cost = [hits ? 1 : 0, over(p) ? 1 : 0, blocked, covered]; // never over another bar (#215) first
        const k = best ? cost.findIndex((c, i) => c !== best.cost[i]) : -1;
        if (!best || (k >= 0 && cost[k] < best.cost[k])) best = { extra, p, cost };
      }
      columns(best.extra);
      at = best.p;
    }
    if (!at) {
      columns();
      at = where(false);
    }
    bar.style.left = `${Math.round(at.left)}px`;
    bar.style.top = `${Math.round(at.top)}px`;
  }

  const api = {
    element: bar,
    buttons,
    show(ids, anchor, { clear = [], spots = [], lines = 1 } = {}) {
      last = { ids, anchor, clear, spots, lines };
      const now = choose(ids, lines);
      showOnly(now);
      buttons.get(more)?.setAttribute('aria-pressed', String(open));
      bar.dataset.show = now.join(' ');
      columns();
      place(anchor, clear, spots);
    },
    hide() {
      bar.hidden = true;
      open = false;
      last = null;
    },
    /** Opens or closes "…": the buttons that did not fit. */
    toggleMore() {
      open = !open;
      if (last && !bar.hidden) api.show(last.ids, last.anchor, { clear: last.clear, spots: last.spots, lines: last.lines });
    },
    pressed(id, on) {
      buttons.get(id).setAttribute('aria-pressed', String(on));
    },
  };
  return api;
}

/** The Done button while placing (bottom right of the view). */
export function createDoneButton(area, item) {
  const b = button(item, 'touch-button touch-done');
  b.id = 'place-done';
  b.hidden = true;
  area.append(b);
  return b;
}
