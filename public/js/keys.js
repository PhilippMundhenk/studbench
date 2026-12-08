// Keyboard shortcuts for the camera, as data: the scene applies the action. Pure, so the mapping
// is tested without a browser. Keys typed into a form field are never taken.

/** Angle of one orbit step, in radians (15°). */
export const ORBIT_STEP = Math.PI / 12;
/** Pan step in screen pixels. */
export const PAN_STEP = 40;
/** Zoom factor of one step. */
export const ZOOM_STEP = 1.25;

const FIELDS = new Set(['INPUT', 'SELECT', 'TEXTAREA']);

/** True when the key goes to a form field (typing there must not move the camera). */
export function isTyping(target) {
  return !!target && (FIELDS.has(target.tagName) || target.isContentEditable === true);
}

const ARROWS = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/**
 * The camera action of a keydown event, or null. Arrows orbit, Shift+arrows pan, + and - zoom,
 * Home resets the view. Ctrl, Alt and Meta combinations belong to the browser and other actions.
 */
export function cameraAction(event) {
  if (event.ctrlKey || event.altKey || event.metaKey || isTyping(event.target)) return null;
  const arrow = ARROWS[event.key];
  if (arrow) {
    const [dx, dy] = arrow;
    if (event.shiftKey) return { type: 'pan', dx: dx * PAN_STEP, dy: dy * PAN_STEP };
    return { type: 'orbit', left: 0 - dx * ORBIT_STEP, up: 0 - dy * ORBIT_STEP };
  }
  if (event.key === '+' || event.key === '=') return { type: 'zoom', factor: ZOOM_STEP };
  if (event.key === '-' || event.key === '_') return { type: 'zoom', factor: 1 / ZOOM_STEP };
  if (event.key === 'Home') return { type: 'reset' };
  return null;
}
