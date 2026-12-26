// First-start gesture help on touch screens (#139): a short animated card of the finger gestures
// (press and lift to place, Done, tap to select, the handles' arrows, the turn button or two fingers,
// pinch to zoom; #240). Grown-ups read a caption under
// each picture; kids mode shows the pictures only, the words stay as the names for screen readers.
// It opens by itself once per browser on a touch screen, and again from the menu (Finger gestures).
// ✓, a tap beside the card, Escape and Back close it.

export const HELP_KEY = 'studbench.gestureHelp';

/** True when the help was closed once in this browser (a browser that refuses storage: false). */
export function wasSeen(storage) {
  try {
    return storage.getItem(HELP_KEY) === 'seen';
  } catch {
    return false;
  }
}

function markSeen(storage) {
  try {
    storage.setItem(HELP_KEY, 'seen');
  } catch {
    // storage full or switched off: it shows again next time
  }
}

/**
 * ui: { dialog, close, show (the menu's button), menuButton, scene }. touch: a touch screen (the help
 * opens by itself once); back: createBack() of menus.js.
 */
export function initGestureHelp(ui, { storage = localStorage, touch = false, back = null } = {}) {
  let from = null;
  function close() {
    if (ui.dialog.hidden) return;
    if (ui.dialog.open) ui.dialog.close();
    ui.dialog.hidden = true;
    markSeen(storage);
    back?.closed(close);
    (from?.getClientRects().length ? from : ui.scene).focus();
  }
  function open(origin = null) {
    from = origin;
    ui.dialog.hidden = false;
    if (!ui.dialog.open) ui.dialog.showModal();
    ui.close.focus();
    back?.opened(close);
  }
  ui.close.addEventListener('click', close);
  ui.dialog.addEventListener('cancel', (event) => { // Escape
    event.preventDefault();
    close();
  });
  // the dialog has no padding of its own, so a click on it (not on its card) is a tap beside the card
  ui.dialog.addEventListener('click', (event) => {
    if (event.target === ui.dialog) close();
  });
  ui.show.addEventListener('click', () => {
    ui.show.closest('details').open = false;
    open(ui.menuButton);
  });
  if (touch && !wasSeen(storage)) open();
  return { open, close };
}
