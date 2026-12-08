// Keyboard help that is not tied to one panel (#42): Escape closes the panel (an overlay card) that
// has the focus, and gives the focus back to the 3D view's toolbar, like its Close button does.
export function initA11y(doc = document) {
  doc.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    const panel = doc.activeElement?.closest?.('.panel-card:not([hidden])');
    const close = panel?.querySelector('button[id$="-close"]');
    if (!close) return;
    event.preventDefault();
    event.stopPropagation(); // the editor's Escape (stop placing) is not meant here
    close.click();
  }, true);
}
