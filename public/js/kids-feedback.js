// Kids mode without words (#138): the editor's status lines stay for screen readers (aria-live) and
// show on screen as a sign only (the style sheet: a red ✗ for "cannot", a green ✓ while the ghost
// fits). This module adds the movement: the ✗ gives a short shake each time something cannot be
// done, and a part put down gets a small pop where it landed. Grown-ups keep the words.

/** True while the page is in kids mode. */
export const isKids = (doc) => doc.documentElement.dataset.kids === 'true';

/** Plays a CSS animation class on an element again from its start. */
export function replay(element, className) {
  element.classList.remove(className);
  void element.offsetWidth; // restart the animation
  element.classList.add(className);
}

/**
 * statuses: the status elements (role=status / aria-live) whose "error" state shakes; area: the
 * view's container for the pop; model: the parts; placing(): whether a part is being placed;
 * screenPoint(position): a part's position on the screen, in the area's coordinates.
 */
export function initKidsFeedback({ statuses, area, model, placing, screenPoint, doc = document }) {
  const watch = new doc.defaultView.MutationObserver((changes) => {
    if (!isKids(doc)) return;
    for (const el of new Set(changes.map((c) => c.target.nodeType === 1 ? c.target : c.target.parentElement))) {
      if (el.dataset.state === 'error' && el.textContent.trim()) replay(el, 'shake');
    }
  });
  for (const el of statuses) watch.observe(el, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['data-state'] });

  model.subscribe((change) => {
    if (change.type !== 'add' || change.batch || !placing() || !isKids(doc)) return;
    const at = screenPoint(change.part.position);
    const pop = Object.assign(doc.createElement('div'), { className: 'pop' });
    pop.style.left = `${at.x}px`;
    pop.style.top = `${at.y}px`;
    area.append(pop);
    pop.addEventListener('animationend', () => pop.remove());
    doc.defaultView.setTimeout(() => pop.remove(), 1000);
  });
}
