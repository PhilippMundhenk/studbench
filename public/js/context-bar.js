// The floating bars of touch editing (#132), inside the 3D view so they work in any page layout:
// - the context bar next to the selected parts: big buttons (Turn, Delete, Copy, Paint, Select
//   more, Done) where the finger is; kids mode shows the icons only, at least 56 px, the bin red;
// - the Done button while placing: the visible way out of placing mode (kids: a pointing hand).
// A component: the editor says which buttons to show and where the selection is; the bar places
// itself (touch.js placeBar) so it never covers the selection or the view's own controls.
import { centreBar, placeBar } from './touch.js';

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

/**
 * The context bar. items: [{ id, icon, kid, label, title, toggle, run }]; `avoid()` returns the
 * elements it must not cover. show(ids, anchor) shows those buttons next to anchor (a rect in the
 * area's coordinates; with { over: true } centred on it); hide(); pressed(id, on) for a toggle.
 */
export function createContextBar(area, items, { label, avoid = () => [] } = {}) {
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

  function place(anchor, over) {
    const box = area.getBoundingClientRect();
    const size = { width: bar.offsetWidth, height: bar.offsetHeight };
    if (over) {
      const at = centreBar(anchor, size, { width: box.width, height: box.height });
      bar.style.left = `${Math.round(at.left)}px`;
      bar.style.top = `${Math.round(at.top)}px`;
      return;
    }
    const rects = avoid().filter((el) => el && !el.hidden && el.getClientRects().length).map((el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left - box.left, top: r.top - box.top, right: r.right - box.left, bottom: r.bottom - box.top };
    });
    const at = placeBar(anchor, size, { width: box.width, height: box.height }, rects);
    bar.style.left = `${Math.round(at.left)}px`;
    bar.style.top = `${Math.round(at.top)}px`;
  }

  return {
    element: bar,
    buttons,
    get shown() { return shown; },
    show(ids, anchor, { over = false } = {}) {
      const key = ids.join(' ');
      if (key !== shown) for (const [id, b] of buttons) b.hidden = !ids.includes(id);
      shown = key;
      bar.hidden = false;
      bar.dataset.show = key;
      place(anchor, over);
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
