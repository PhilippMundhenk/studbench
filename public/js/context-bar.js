// The floating bars of touch editing (#132), inside the 3D view so they work in any page layout:
// - the context bar next to the selected parts: big buttons (Turn, Delete, Copy, Paint, Select
//   more, Done) where the finger is; kids mode shows the icons only, at least 56 px, the bin red;
// - the Done button while placing: the visible way out of placing mode (kids: a pointing hand).
// A component: the editor says which buttons to show and where the selection is; the bar places
// itself (touch.js placeBar) so it never covers the selection, the ring around it that the
// selection's handles use (--handle-room on the view, #212) or the view's other bars (#215).
import { placeBar } from './touch.js';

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

/**
 * The context bar. items: [{ id, icon, kid, label, title, toggle, run }]; `avoid()` returns the
 * elements it must not cover. show(ids, anchor) shows those buttons next to anchor (a rect in the
 * area's coordinates; { clear: rects } more rects to keep free); hide(); pressed(id, on) for a toggle.
 */
export function createContextBar(area, items, { label, avoid }) {
  const bar = document.createElement('div');
  bar.className = 'touch-bar';
  bar.id = 'touch-bar';
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', label);
  bar.hidden = true;
  const buttons = new Map(items.map((item) => [item.id, button(item, 'touch-button')]));
  bar.append(...buttons.values());
  area.append(bar);
  let shown = '';

  /**
   * The buttons in even rows, as few as fit the view's width (#215): a tight box covers less of the
   * view than a wide one with a half-empty second row.
   */
  function columns() {
    const shown = [...buttons.values()].filter((b) => b.getClientRects().length); // kids mode hides some by CSS
    const count = shown.length;
    const first = shown[0];
    if (!first) return;
    const style = getComputedStyle(bar);
    const gap = parseFloat(style.columnGap) || 0;
    const room = area.clientWidth - 16 - (bar.offsetWidth - bar.clientWidth) - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const fit = Math.max(1, Math.floor((room + gap) / (first.offsetWidth + gap)));
    const rows = Math.ceil(count / fit);
    bar.style.gridTemplateColumns = `repeat(${Math.ceil(count / rows)}, auto)`;
  }

  function place(anchor, clear) {
    const box = area.getBoundingClientRect();
    const size = { width: bar.offsetWidth, height: bar.offsetHeight };
    const rects = avoid().filter((el) => el && !el.hidden && el.getClientRects().length).map((el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left - box.left, top: r.top - box.top, right: r.right - box.left, bottom: r.bottom - box.top };
    });
    const at = placeBar(anchor, size, { width: box.width, height: box.height }, [...rects, ...clear], undefined, undefined, { room: handleRoom(area) });
    bar.style.left = `${Math.round(at.left)}px`;
    bar.style.top = `${Math.round(at.top)}px`;
  }

  return {
    element: bar,
    buttons,
    show(ids, anchor, { clear = [] } = {}) {
      const key = ids.join(' ');
      if (key !== shown) for (const [id, b] of buttons) b.hidden = !ids.includes(id);
      shown = key;
      bar.hidden = false;
      bar.dataset.show = key;
      columns();
      place(anchor, clear);
    },
    hide() {
      bar.hidden = true;
      shown = '';
    },
    pressed(id, on) {
      buttons.get(id).setAttribute('aria-pressed', String(on));
    },
  };
}

/** The Done button while placing (bottom right of the view). */
export function createDoneButton(area, item) {
  const b = button(item, 'touch-button touch-done');
  b.id = 'place-done';
  b.hidden = true;
  area.append(b);
  return b;
}
