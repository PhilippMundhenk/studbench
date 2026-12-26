// A part dragged from the palette into the view (#211). A finger (or the mouse) that comes down on a
// part tile and moves sideways, or is held a moment and then moves, takes the part along: placing
// starts with that part, the ghost shows where the finger is over the view and lifting the finger puts
// the part down there, as a press on the view does. Off the view (still over the palette, a bar or a
// button) there is no ghost, and lifting there places nothing. A swipe up or down on the list still
// scrolls it; a tap still starts placing (the tile's click). The rule is pickUp() in touch.js.
import { pickUp } from './touch.js';

/**
 * Wires the drag on `root` (the palette). `onView(x, y)` tells whether a point (client px) is on the
 * 3D view; `start(part, tile)` starts placing the part and returns a promise for when its ghost is
 * there; `aim(x, y)`, `drop(x, y)` and `cancel()` are the editor's. Returns { state() } for tests.
 */
export function createPaletteDrag(root, { onView, start, aim, drop, cancel, now = () => performance.now() }) {
  let drag = null; // { pointerId, part, tile, x, y, t, mouse, picked, ready }
  let swallow = 0; // until when a click on a tile is the end of a drag, not a tap

  function end() {
    drag = null;
    root.classList.remove('dragging-part');
  }

  root.addEventListener('pointerdown', (event) => {
    const tile = event.target.closest?.('.part-tile');
    if (!tile || !root.contains(tile) || (event.pointerType === 'mouse' && event.button !== 0)) return;
    drag = { pointerId: event.pointerId, part: tile.dataset.part, tile, x: event.clientX, y: event.clientY, t: now(), mouse: event.pointerType === 'mouse', picked: false, ready: null };
  });

  // a picked-up part must not scroll the list: the touchmove that follows the pointermove is cancelled
  root.addEventListener('touchmove', (event) => {
    if (drag?.picked && event.cancelable) event.preventDefault();
  }, { passive: false });
  // a long press on a tile is no context menu (Android), and its picture is not dragged by the browser
  root.addEventListener('contextmenu', (event) => { if (event.target.closest?.('.part-tile')) event.preventDefault(); });
  root.addEventListener('dragstart', (event) => { if (event.target.closest?.('.part-tile')) event.preventDefault(); });

  function move(event) {
    if (drag?.pointerId !== event.pointerId) return;
    const x = event.clientX;
    const y = event.clientY;
    if (!drag.picked) {
      const what = pickUp({ dx: x - drag.x, dy: y - drag.y, held: now() - drag.t, mouse: drag.mouse });
      if (what === 'wait') return;
      if (what === 'scroll') {
        end();
        return;
      }
      drag.picked = true;
      root.classList.add('dragging-part');
      drag.ready = Promise.resolve(start(drag.part, drag.tile));
    }
    const at = { x, y };
    drag.ready.then(() => {
      if (!drag?.picked) return;
      if (onView(at.x, at.y)) aim(at.x, at.y);
      else cancel();
    });
  }

  async function up(event) {
    if (drag?.pointerId !== event.pointerId) return;
    const was = drag;
    end();
    if (!was.picked) return;
    swallow = now() + 400;
    await was.ready;
    if (event.type === 'pointerup' && onView(event.clientX, event.clientY)) drop(event.clientX, event.clientY);
    else cancel();
  }

  // the mouse is not captured by the tile: its moves and its release are followed on the whole page
  document.addEventListener('pointermove', move);
  document.addEventListener('pointerup', (event) => { up(event); });
  document.addEventListener('pointercancel', (event) => { up(event); });
  root.addEventListener('click', (event) => {
    if (now() < swallow && event.target.closest?.('.part-tile')) {
      event.stopPropagation();
      event.preventDefault();
    }
  }, true);

  return { state: () => (drag ? { part: drag.part, picked: drag.picked } : null) };
}
