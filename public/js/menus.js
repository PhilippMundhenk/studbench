// Compact toolbar menus (#92): "File" and "Tools" are buttons that open a list of actions below
// them (the disclosure pattern: aria-expanded on the button, Escape or a tap elsewhere closes it).
// In kids mode the CSS shows the lists' big icons in the bar instead, so no menu has to be opened.
// Panels give the focus back to the button that opened them; when that button sits in a closed
// menu, the menu's own button takes the focus.

const shown = (el) => el.getClientRects().length > 0;

export function initMenus(doc = document) {
  const menus = [...doc.querySelectorAll('.tool-menu')].map((menu) => {
    const button = menu.querySelector('.tool-menu-button');
    const list = menu.querySelector('.tool-menu-list');
    const set = (open) => {
      button.setAttribute('aria-expanded', String(open));
      menu.dataset.open = String(open);
    };
    set(false);
    button.addEventListener('click', () => {
      const open = button.getAttribute('aria-expanded') !== 'true';
      for (const other of menus) if (other !== entry) other.set(false);
      set(open);
      if (open) list.querySelector('button:not([disabled])')?.focus();
    });
    list.addEventListener('click', (event) => {
      if (event.target.closest('button')) set(false);
    });
    menu.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || button.getAttribute('aria-expanded') !== 'true') return;
      event.preventDefault();
      event.stopPropagation();
      set(false);
      button.focus();
    });
    for (const item of list.querySelectorAll('button')) {
      const focus = item.focus.bind(item);
      item.focus = (options) => (shown(item) ? focus(options) : button.focus(options));
    }
    const entry = { menu, set };
    return entry;
  });
  doc.addEventListener('pointerdown', (event) => {
    for (const { menu, set } of menus) if (!menu.contains(event.target)) set(false);
  });
  return { close: () => menus.forEach(({ set }) => set(false)) };
}
