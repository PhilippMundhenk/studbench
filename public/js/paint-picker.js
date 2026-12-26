// The colour picker of Paint (#152): a tap on Paint in the context bar opens swatches right at the
// bar; a tap on a swatch paints the selection at once (one undo step) and closes the picker. A tap
// outside, Escape or Back close it without a change. The selection's colour is marked. Kids get the
// starter colours only, 56 px and more, no words; grown-ups get the colours used most in the model
// first, a "More colours" step for the rest, and the names as tooltips and accessible names.
// The palette's colour stays the colour for new parts: Paint does not use it.

/** The order of the colours: the ones used most in the model first, then the palette's order. */
export function colourOrder(colours, used = new Map()) {
  return colours.map((c, i) => ({ c, i, n: used.get(c.code) ?? 0 }))
    .sort((a, b) => b.n - a.n || a.i - b.i)
    .map(({ c }) => c);
}

export const FIRST = 6; // grown-ups: swatches shown before "More colours"

const STEPS = { ArrowLeft: -1, ArrowRight: 1 };
/**
 * The button an arrow key moves to (#178): left and right one button, up and down one row of
 * `columns`, staying inside the `count` buttons; from none (-1) the first. -1 for any other key.
 */
export function stepIndex(index, key, count, columns) {
  const step = STEPS[key] ?? (key === 'ArrowUp' ? -columns : key === 'ArrowDown' ? columns : 0);
  if (!step || !count) return -1;
  if (index < 0) return 0;
  return Math.min(count - 1, Math.max(0, index + step));
}

/**
 * area: the view's container; options: colours() the colours to offer ({ code, name, rgb }, in order),
 * kids() kids mode, current() the selection's colour or null, label / more texts, onPick(code),
 * back: createBack() of menus.js (optional), avoid(): rects (area coordinates) to keep free,
 * owner(): the Paint button (a tap on it toggles the picker; it is not a tap outside),
 * returnFocus(): where the keyboard goes when the picker closes with the focus in it (#178).
 */
export function createPaintPicker(area, { colours, kids, current, label, more, onPick, back = null, avoid, owner, returnFocus = null }) {
  const doc = area.ownerDocument;
  const box = doc.createElement('div');
  box.className = 'paint-picker';
  box.id = 'paint-picker';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', label);
  box.hidden = true;
  area.append(box);
  let all = false;

  function swatch(c, now) {
    const b = doc.createElement('button');
    b.type = 'button';
    b.className = 'swatch paint-swatch';
    b.dataset.colour = String(c.code);
    b.style.backgroundColor = `#${c.rgb.toString(16).padStart(6, '0')}`;
    b.setAttribute('aria-label', c.name);
    b.title = c.name;
    b.setAttribute('aria-pressed', String(c.code === now));
    b.addEventListener('click', () => {
      close();
      onPick(c.code);
    });
    return b;
  }

  function fill() {
    const list = colours();
    const now = current();
    const shown = kids() || all ? list : list.slice(0, FIRST);
    box.replaceChildren(...shown.map((c) => swatch(c, now)));
    if (shown.length < list.length) {
      const b = doc.createElement('button');
      b.type = 'button';
      b.className = 'button paint-more';
      b.textContent = more;
      b.addEventListener('click', () => {
        all = true;
        fill();
        place(anchorRect);
        box.querySelector(`.paint-swatch:nth-child(${FIRST + 1})`)?.focus();
      });
      box.append(b);
    }
  }

  let anchorRect = null;
  /** Next to `anchor` (the Paint button, area coordinates): above it, else below, inside the view. */
  function place(anchor) {
    const view = area.getBoundingClientRect();
    const w = box.offsetWidth;
    const h = box.offsetHeight;
    const gap = 8;
    const centred = Math.max(gap, Math.min(view.width - w - gap, (anchor.left + anchor.right) / 2 - w / 2));
    const keep = avoid?.() ?? [];
    const free = ({ left, top }) => top >= gap && top + h <= view.height - gap && left >= gap && left + w <= view.width - gap
      && keep.every((r) => left + w <= r.left || left >= r.right || top + h <= r.top || top >= r.bottom);
    const above = anchor.top - gap - h;
    const below = anchor.bottom + gap;
    // above or below the button; else (the bar in rows, the handles beside it, #237) the free place nearest to it
    const near = [];
    for (let top = gap; top + h <= view.height - gap; top += 8) for (let left = gap; left + w <= view.width - gap; left += 8) near.push({ left, top });
    const d = (p) => Math.hypot(p.left + w / 2 - (anchor.left + anchor.right) / 2, p.top + h / 2 - (anchor.top + anchor.bottom) / 2);
    const at = [{ left: centred, top: above }, { left: centred, top: below }].find(free)
      ?? near.filter(free).sort((a, b) => d(a) - d(b))[0]
      ?? { left: centred, top: above >= gap ? above : Math.min(below, view.height - h - gap) };
    box.style.left = `${Math.round(at.left)}px`;
    box.style.top = `${Math.round(Math.max(gap, at.top))}px`;
  }

  function outside(event) {
    if (!box.contains(event.target) && !owner?.()?.contains(event.target)) {
      event.stopPropagation(); // a tap beside the picker only closes it, it does not select or place
      close();
    }
  }
  // the keyboard (#178): arrows move between the swatches, Enter paints, Escape closes; these keys
  // stay in the picker (an arrow must not move the selected part behind it)
  function key(event) {
    if (event.key === 'Escape') {
      event.stopPropagation();
      close();
      return;
    }
    const buttons = [...box.querySelectorAll('button')];
    const at = buttons.indexOf(doc.activeElement);
    if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      buttons[Math.max(0, at)]?.click();
      return;
    }
    const columns = buttons.filter((b) => b.offsetTop === buttons[0].offsetTop).length;
    const next = stepIndex(at, event.key, buttons.length, columns);
    if (next < 0) return;
    event.preventDefault();
    event.stopPropagation();
    buttons[next].focus();
  }

  function open(anchor) {
    all = false;
    anchorRect = anchor;
    fill();
    box.hidden = false;
    place(anchor);
    doc.addEventListener('pointerdown', outside, true);
    doc.addEventListener('keydown', key, true);
    back?.opened(close);
    (box.querySelector('[aria-pressed="true"]') ?? box.querySelector('button'))?.focus();
  }

  function close() {
    if (box.hidden) return;
    const inside = box.contains(doc.activeElement);
    box.hidden = true;
    if (inside) returnFocus?.()?.focus(); // the keyboard goes back to where it came from
    doc.removeEventListener('pointerdown', outside, true);
    doc.removeEventListener('keydown', key, true);
    back?.closed(close);
  }

  return { element: box, open, close, get isOpen() { return !box.hidden; } };
}
