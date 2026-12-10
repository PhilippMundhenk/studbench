// Kids mode without words (#138, #151): the editor's status lines stay for screen readers (aria-live)
// and are not shown on screen. What a child sees is told at the part: the ghost is green or red, and
// ONE small sign (✓ or ✗) sits on top of the ghost and follows it. It is not a button: no disc, no
// shadow, and the pointer goes through it (the editor ignores a tap on it, so a tap there never places
// a part far away). Each time something cannot be done the sign shakes; without a ghost a ✗ shows for a
// moment where the child works (the selection, or the middle of the view). A part put down gets a small
// pop where it landed. Grown-ups keep the words.

/** True while the page is in kids mode. */
export const isKids = (doc) => doc.documentElement.dataset.kids === 'true';

/** Plays a CSS animation class on an element again from its start. */
export function replay(element, className) {
  element.classList.remove(className);
  void element.offsetWidth; // restart the animation
  element.classList.add(className);
}

const FLASH_MS = 1200; // a ✗ without a ghost stays this long

/**
 * statuses: the status elements (role=status / aria-live) whose "error" state shakes; the view's status
 * lines shake the sign at the ghost, the panels' status lines (in a .panel-card) their own sign.
 * area: the view's container (it sends `ghostmove`, see editor.js); model: the parts; placing():
 * whether a part is being placed; screenPoint(position): a part's position on the screen, in client
 * coordinates; signAt(): where a ✗ without a ghost goes (client coordinates) or null for the middle.
 */
export function initKidsFeedback({ statuses, area, model, placing, screenPoint, signAt = () => null, doc = document }) {
  const win = doc.defaultView;
  const badge = Object.assign(doc.createElement('div'), { className: 'ghost-badge', hidden: true });
  badge.setAttribute('aria-hidden', 'true'); // the status lines say it for screen readers
  area.append(badge);
  let ghost = null; // { x, y, ok } in the area's coordinates, or null
  let flash = 0;

  /** A client point in the area's coordinates. */
  const local = (p) => {
    const r = area.getBoundingClientRect();
    return { x: p.x - r.left, y: p.y - r.top };
  };
  function put(at, state) {
    badge.style.left = `${Math.round(at.x)}px`;
    badge.style.top = `${Math.round(at.y)}px`;
    badge.dataset.state = state;
    badge.hidden = false;
  }

  area.addEventListener('ghostmove', (event) => {
    ghost = event.detail;
    if (ghost) {
      win.clearTimeout(flash);
      put(ghost, ghost.ok ? 'ok' : 'error');
    } else if (!flash) {
      badge.hidden = true;
    }
  });

  /** Something could not be done: the sign at the ghost shakes, or a ✗ shows for a moment. */
  function nope() {
    if (!ghost) {
      const at = signAt();
      const r = area.getBoundingClientRect();
      put(at ? local(at) : { x: r.width / 2, y: r.height / 2 }, 'error');
      win.clearTimeout(flash);
      flash = win.setTimeout(() => {
        flash = 0;
        if (!ghost) badge.hidden = true;
      }, FLASH_MS);
    } else {
      badge.dataset.state = 'error';
    }
    replay(badge, 'shake');
  }

  const watch = new win.MutationObserver((changes) => {
    if (!isKids(doc)) return;
    let sign = false;
    for (const el of new Set(changes.map((c) => c.target.nodeType === 1 ? c.target : c.target.parentElement))) {
      if (el.dataset.state !== 'error' || !el.textContent.trim()) continue;
      if (el.closest('.panel-card')) replay(el, 'shake'); // a panel's own sign
      else sign = true;
    }
    if (sign) nope(); // one sign for one state (#151), also when both status lines say it
  });
  for (const el of statuses) watch.observe(el, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['data-state'] });

  model.subscribe((change) => {
    if (change.type !== 'add' || change.batch || !placing() || !isKids(doc)) return;
    const at = local(screenPoint(change.part.position));
    const pop = Object.assign(doc.createElement('div'), { className: 'pop' });
    pop.style.left = `${at.x}px`;
    pop.style.top = `${at.y}px`;
    area.append(pop);
    pop.addEventListener('animationend', () => pop.remove());
    win.setTimeout(() => pop.remove(), 1000);
  });
  return { badge };
}
