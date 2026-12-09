// Phones held upright (#137): the page never scrolls. The 3D view is on top and the parts are a
// bottom sheet with three heights: peek (kids: the colours and the first row of tiles; grown-ups:
// the first row of parts), half and full. Its handle is dragged to any height and snaps to the
// nearest one, and a tap on it (or Enter) goes to the next. Choosing a part goes back to peek, so
// the view is big again for placing it. The panels (instructions, gallery, stability, …) take the
// sheet's place at the bottom while they are open, so the view above them keeps the model in sight.
// CSS does the layout (app.css, "Phone sheets"); this module keeps the state in data-sheet and the
// height of what is at the bottom in --sheet-h, which the floating build buttons stand on.
import { t } from './i18n.js';

// the same width as the phone rules in app.css
export const SHEET_QUERY = '(max-width: 700px)';
export const STATES = Object.freeze(['peek', 'half', 'full']);
// a move of the finger shorter than this is a tap
export const DRAG_SLOP = 8;
const CLICK_AFTER_MS = 600;

/** The next state for a tap on the handle: peek, half, full, then peek again. */
export function nextState(state) {
  return STATES[(STATES.indexOf(state) + 1) % STATES.length];
}

/** The state whose height ({ peek, half, full } in px) is nearest to `height`. */
export function snapState(height, heights) {
  return STATES.reduce((best, s) => (Math.abs(heights[s] - height) < Math.abs(heights[best] - height) ? s : best), STATES[0]);
}

/** The panel that stands in for the sheet: an open panel of the view, not the PIN question. */
export function openPanel(workspace) {
  return [...workspace.querySelectorAll(':scope > .panel-card:not(#pin-panel)')].find((p) => !p.hidden) ?? null;
}

export function initSheet(ui, { doc = document } = {}) {
  const root = doc.documentElement;
  const win = doc.defaultView;
  const media = win.matchMedia(SHEET_QUERY);
  let state = 'peek';

  // the height of the bottom of the screen that is not view: an open panel, else the parts
  function measure() {
    const panel = media.matches ? openPanel(ui.workspace) : null;
    const height = !media.matches ? 0 : panel ? panel.offsetHeight : ui.palette.hidden ? 0 : ui.palette.offsetHeight;
    root.style.setProperty('--sheet-h', `${height}px`);
  }

  function set(next) {
    state = next;
    root.dataset.sheet = state;
    ui.handle.setAttribute('aria-expanded', String(state !== 'peek'));
    const label = state === 'full' ? t('sheet.smaller') : t('sheet.bigger');
    ui.handle.setAttribute('aria-label', label);
    ui.handle.title = label;
    measure();
  }

  // the heights of the three states as the CSS gives them now (set and put back at once, so
  // nothing is drawn or resized in between)
  function heights() {
    const out = {};
    for (const s of STATES) {
      root.dataset.sheet = s;
      out[s] = ui.palette.offsetHeight;
    }
    root.dataset.sheet = state;
    return out;
  }

  // drag the handle: the sheet follows the finger and snaps to the nearest state when it lets go
  let drag = null;
  let skipClickUntil = -Infinity; // a mouse's drag ends in a click, which is no tap
  ui.handle.addEventListener('pointerdown', (event) => {
    if (!media.matches || event.button > 0) return;
    drag = { id: event.pointerId, y: event.clientY, start: ui.palette.offsetHeight, heights: heights(), moved: false };
    ui.handle.setPointerCapture?.(event.pointerId);
  });
  ui.handle.addEventListener('pointermove', (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    const dy = event.clientY - drag.y;
    if (!drag.moved && Math.abs(dy) < DRAG_SLOP) return;
    drag.moved = true;
    const height = Math.min(drag.heights.full, Math.max(drag.heights.peek, drag.start - dy));
    ui.palette.style.height = `${Math.round(height)}px`;
    measure();
  });
  const end = (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    const { moved, heights: at } = drag;
    drag = null;
    if (!moved) {
      // a finger's tap: right away (its click is cancelled below: the sheet moves before it, so it
      // would land on a part under the finger, and after a drag the browser sends none)
      if (event.type === 'pointerup' && event.pointerType === 'touch') set(nextState(state));
      return;
    }
    if (event.pointerType !== 'touch') skipClickUntil = event.timeStamp + CLICK_AFTER_MS;
    const height = ui.palette.offsetHeight;
    ui.palette.style.height = '';
    set(snapState(height, at));
  };
  ui.handle.addEventListener('pointerup', end);
  ui.handle.addEventListener('pointercancel', end);
  ui.handle.addEventListener('touchend', (event) => { if (media.matches) event.preventDefault(); }, { passive: false });
  // the one click after a mouse's drag (not one from the keyboard, detail 0) is no tap
  const after = (event) => {
    if (event.detail === 0 || event.timeStamp > skipClickUntil) return false;
    skipClickUntil = -Infinity;
    return true;
  };
  ui.handle.addEventListener('click', (event) => {
    if (after(event)) return;
    set(nextState(state));
  });

  // a chosen part: back to peek, so the view is big for placing it
  ui.palette.addEventListener('click', (event) => {
    if (media.matches && event.target.closest('.part-tile') && state !== 'peek') set('peek');
  });

  // what is at the bottom changes: the parts are hidden or shown, a panel opens or closes, a state
  // (a ResizeObserver reports before the next paint; the attributes that change it are followed at once,
  // so nothing waits a frame on a wrong --sheet-h)
  const watched = [ui.palette, ...ui.workspace.querySelectorAll(':scope > .panel-card')];
  if (typeof win.ResizeObserver === 'function') {
    const observer = new win.ResizeObserver(measure);
    for (const el of watched) observer.observe(el);
  }
  const changes = new win.MutationObserver(measure);
  for (const el of watched) changes.observe(el, { attributes: true, attributeFilter: ['hidden', 'data-finding'] });
  changes.observe(root, { attributes: true, attributeFilter: ['data-kids', 'data-fullscreen', 'data-toolbar'] });
  media.addEventListener('change', measure);
  set(state);
  return {
    get state() { return state; },
    set,
    measure,
  };
}
