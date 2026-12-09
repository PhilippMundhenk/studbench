// Compact toolbar menus (#92): "File" and "Tools" are buttons that open a list of actions below
// them (the disclosure pattern: aria-expanded on the button, Escape or a tap elsewhere closes it).
// In kids mode the CSS shows the lists' big icons in the bar instead, so no menu has to be opened.
// Panels give the focus back to the button that opened them; when that button sits in a closed
// menu, the menu's own button takes the focus.
// Back (#139): an open menu, the ☰ drawer or the gesture help add one step to the browser's
// history, so the phone's Back button closes them instead of leaving the page (createBack).

const shown = (el) => el.getClientRects().length > 0;

/**
 * Back closes what is open (#139). opened(close) when something opens: the first one adds a history
 * step; closed(close) when it closes by other means: the last one takes the step away again (after
 * the current task, so switching from one menu to another keeps the step). Back (popstate) calls
 * every close() still open, newest first.
 */
export function createBack(win = window) {
  const open = [];
  let pushed = false;
  let skip = 0; // popstate events of our own history.back()
  const sync = () => {
    if (open.length && !pushed) {
      win.history.pushState({ studbench: 'open' }, '');
      pushed = true;
    } else if (!open.length && pushed) {
      pushed = false;
      skip += 1;
      win.history.back();
    }
  };
  win.addEventListener('popstate', () => {
    if (skip) {
      skip -= 1;
      return;
    }
    if (!pushed) return;
    pushed = false;
    for (const close of open.splice(0).reverse()) close();
  });
  return {
    opened(close) {
      if (!open.includes(close)) open.push(close);
      sync();
    },
    closed(close) {
      const i = open.indexOf(close);
      if (i < 0) return;
      open.splice(i, 1);
      win.setTimeout(sync, 0);
    },
  };
}

export function initMenus(doc = document, back = null) {
  const menus = [...doc.querySelectorAll('.tool-menu')].map((menu) => {
    const button = menu.querySelector('.tool-menu-button');
    const list = menu.querySelector('.tool-menu-list');
    const close = () => set(false);
    const set = (open) => {
      button.setAttribute('aria-expanded', String(open));
      menu.dataset.open = String(open);
      if (open) back?.opened(close);
      else back?.closed(close);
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
}
