// A part dragged from the palette into the view (#211). A finger (or the mouse) that comes down on a
// part tile and moves sideways, or is held a moment and then moves, takes the part along: placing
// starts with that part, the ghost shows where the finger is over the view and lifting the finger puts
// the part down there, as a press on the view does. Off the view (still over the palette, a bar or a
// button) there is no ghost, and lifting there places nothing. A swipe up or down on the list still
// scrolls it; a tap still starts placing (the tile's click). The rule is pickUp() in touch.js.
// The phone's bottom sheet (#242): the view is above the parts, so the way to the view is up, the
// way the list scrolls. There a drag up or down on a tile scrolls the list with the finger (the tile
// lets no browser scroll start, so the finger stays ours), and the moment the finger leaves the sheet
// at its top the part comes along, the list back where it was: straight up into the view works as a
// drag sideways does beside a side palette. A hold or a sideways move picks it up at once, as before.
import { pickUp, travelled } from './touch.js';

/**
 * What a finger on a tile in the bottom sheet does now (#242), `y` its height on the screen, `top`
 * the sheet's top edge: 'pick' once it is above the sheet, else what pickUp() says, where 'scroll'
 * means the list follows the finger.
 */
export function sheetPickUp({ dx, dy, held, y, top }) {
  if (y < top && travelled({ x: 0, y: 0 }, { x: dx, y: dy })) return 'pick';
  return pickUp({ dx, dy, held });
}

/**
 * Wires the drag on `root` (the palette). `onView(x, y)` tells whether a point (client px) is on the
 * 3D view; `start(part, tile)` starts placing the part and returns a promise for when its ghost is
 * there; `aim(x, y)`, `drop(x, y)` and `cancel()` are the editor's.
 */
export function createPaletteDrag(root, { onView, start, aim, drop, cancel, sheet = null, now = () => performance.now() }) {
  let drag = null; // { pointerId, part, tile, x, y, t, mouse, picked, ready, sheet, list, scrolled }
  let swallow = 0; // until when a click on a tile is the end of a drag, not a tap
  let scrolled = false; // the finger just scrolled the sheet's list: the click of that same touch is no tap (#242)

  function end() {
    drag = null;
    root.classList.remove('dragging-part');
  }

  root.addEventListener('pointerdown', (event) => {
    const tile = event.target.closest?.('.part-tile');
    if (!tile || !root.contains(tile) || (event.pointerType === 'mouse' && event.button !== 0)) return;
    scrolled = false; // a new touch: its click is its own
    const mouse = event.pointerType === 'mouse';
    const list = tile.closest('.palette-scroll');
    drag = { pointerId: event.pointerId, part: tile.dataset.part, tile, x: event.clientX, y: event.clientY, t: now(), mouse, picked: false, ready: null,
      sheet: !mouse && !!sheet?.(), list, from: list?.scrollTop ?? 0, scrolled: false };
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
      const moved = { dx: x - drag.x, dy: y - drag.y, held: now() - drag.t };
      const what = drag.sheet && (drag.scrolled || pickUp(moved) === 'scroll')
        ? sheetPickUp({ ...moved, held: drag.scrolled ? 0 : moved.held, y, top: root.getBoundingClientRect().top })
        : pickUp({ ...moved, mouse: drag.mouse });
      if (what === 'wait') return;
      if (what === 'scroll' && drag.sheet && drag.list) {
        // the sheet's list follows the finger until it leaves the sheet
        drag.scrolled = true;
        drag.list.scrollTop = drag.from - moved.dy;
        return;
      }
      if (what === 'scroll') {
        end();
        return;
      }
      if (drag.scrolled) drag.list.scrollTop = drag.from; // the list back where the drag began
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
    if (was.scrolled && !was.picked) scrolled = true; // a scroll by the finger is no tap: the click it may bring is swallowed
    if (!was.picked) return;
    swallow = now() + 400;
    await was.ready;
    if (event.type === 'pointerup' && onView(event.clientX, event.clientY)) drop(event.clientX, event.clientY);
    else cancel();
  }

  // the mouse is not captured by the tile: its moves and its release are followed on the whole page
  document.addEventListener('pointermove', move);
  for (const type of ['pointerup', 'pointercancel']) document.addEventListener(type, up);
  root.addEventListener('click', (event) => {
    // the browser's click after a drag; not the one start() sends to begin placing (#242)
    if (event.isTrusted && (now() < swallow || scrolled) && event.target.closest?.('.part-tile')) {
      scrolled = false;
      event.stopPropagation();
      event.preventDefault();
    }
  }, true);
}
