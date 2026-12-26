// A short haptic tick by touch (#132): when a part is selected, placed or deleted by finger, the
// device gives a short buzz where the browser offers navigator.vibrate (Android Chrome; not Safari,
// not desktops). On by default, off with a checkbox in the menu. Works over plain http.
const KEY = 'studbench.haptics';
const TICK_MS = 12;

/** The saved choice; on unless it was switched off. */
export function readHaptics(storage) {
  try {
    return storage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
}

export function writeHaptics(storage, on) {
  try {
    storage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    // private mode: the choice lasts until the page is closed
  }
}

/** One tick (or a pattern of ms, #214) when it is on and the browser can; true when it buzzed. */
export function tick(nav, on, ms = TICK_MS) {
  if (!on || typeof nav?.vibrate !== 'function') return false;
  try {
    return nav.vibrate(ms) !== false;
  } catch {
    return false;
  }
}
