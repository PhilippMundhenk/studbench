// A bigger building area (#92): the toolbar, the parts palette and the footer can be hidden, each
// remembered per profile in this browser, and a full-screen building mode hides everything but the
// view and the build buttons, which float over it. Full screen uses the Fullscreen API where the
// browser has it and allows it; without it (iPhone Safari, a refusal) the page still hides its bars,
// so the mode works over plain http too. The footer's disclaimer and the LDraw licence stay one
// click away in the About panel (the ⓘ button in the bar, or the menu).
import { isTyping } from './keys.js';

export const LAYOUT_KEY = 'studbench.layout';
export const DEFAULT_LAYOUT = Object.freeze({ toolbar: true, palette: true, footer: true });

/** The layout of a profile: { toolbar, palette, footer } (true = shown). */
export function readLayout(storage, profile) {
  try {
    const saved = JSON.parse(storage.getItem(LAYOUT_KEY))?.[profile] ?? {};
    return Object.fromEntries(Object.keys(DEFAULT_LAYOUT).map((k) => [k, typeof saved[k] === 'boolean' ? saved[k] : DEFAULT_LAYOUT[k]]));
  } catch {
    return { ...DEFAULT_LAYOUT };
  }
}

/** Keeps a profile's layout; a browser that refuses only forgets it when the page closes. */
export function writeLayout(storage, profile, layout) {
  try {
    let all = {};
    try { all = JSON.parse(storage.getItem(LAYOUT_KEY)) ?? {}; } catch { /* damaged: start again */ }
    storage.setItem(LAYOUT_KEY, JSON.stringify({ ...all, [profile]: layout }));
  } catch {
    // storage full or switched off
  }
}

/** True for the full-screen key: F without Ctrl, Alt or Meta, not typed into a field. */
export function isFullscreenKey(event) {
  return (event.key === 'f' || event.key === 'F') && !event.ctrlKey && !event.altKey && !event.metaKey && !isTyping(event.target);
}

export function initLayout(app, ui, { storage = localStorage, doc = document } = {}) {
  const root = doc.documentElement;
  const profile = () => app.profiles?.active?.id ?? 'main';
  let layout = readLayout(storage, profile());

  function show() {
    root.dataset.toolbar = String(layout.toolbar);
    root.dataset.palette = String(layout.palette);
    root.dataset.footer = String(layout.footer);
    ui.toolbars.hidden = !layout.toolbar;
    ui.toolbarShow.hidden = layout.toolbar;
    ui.palette.hidden = !layout.palette;
    ui.paletteShow.hidden = layout.palette;
    ui.footer.hidden = !layout.footer;
    ui.aboutOpen.hidden = layout.footer;
    ui.footerShow.hidden = layout.footer;
  }
  function set(part, value, focus) {
    layout = { ...layout, [part]: value };
    writeLayout(storage, profile(), layout);
    show();
    focus?.focus();
  }
  ui.toolbarHide.addEventListener('click', () => set('toolbar', false, ui.toolbarShow));
  ui.toolbarShow.addEventListener('click', () => set('toolbar', true, ui.toolbarHide));
  ui.paletteHide.addEventListener('click', () => set('palette', false, ui.paletteShow));
  ui.paletteShow.addEventListener('click', () => set('palette', true, ui.paletteHide));
  ui.footerHide.addEventListener('click', () => set('footer', false, ui.aboutOpen));
  ui.footerShow.addEventListener('click', () => {
    set('footer', true);
    closeAbout();
  });
  // another profile: its own layout
  doc.addEventListener('studbench-kids', () => {
    layout = readLayout(storage, profile());
    show();
  });

  // About: the disclaimer and the parts licence, one click away when the footer is hidden
  let aboutFrom = ui.aboutOpen;
  function openAbout(from) {
    aboutFrom = from;
    ui.about.hidden = false;
    ui.aboutClose.focus();
  }
  function closeAbout() {
    ui.about.hidden = true;
    (aboutFrom.getClientRects().length ? aboutFrom : ui.scene).focus();
  }
  ui.aboutOpen.addEventListener('click', () => openAbout(ui.aboutOpen));
  ui.menuAbout.addEventListener('click', () => {
    ui.menuAbout.closest('details').open = false;
    openAbout(ui.menuButton);
  });
  ui.aboutClose.addEventListener('click', closeAbout);
  // the menu drawer covers its own button: it closes with its ✕, Escape, or a click outside
  const menu = ui.menuButton.closest('details');
  const closeMenu = () => {
    menu.open = false;
    ui.menuButton.focus();
  };
  ui.menuClose.addEventListener('click', closeMenu);
  doc.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && menu.open) closeMenu();
  });
  doc.addEventListener('pointerdown', (event) => {
    if (menu.open && !menu.contains(event.target)) menu.open = false;
  });

  // full screen
  const api = typeof root.requestFullscreen === 'function' && doc.fullscreenEnabled !== false;
  const full = () => root.dataset.fullscreen === 'true';
  function setFull(on) {
    root.dataset.fullscreen = String(on);
    ui.fullscreen.setAttribute('aria-pressed', String(on));
    const label = on ? 'Leave full screen' : 'Full screen';
    ui.fullscreen.setAttribute('aria-label', label);
    ui.fullscreen.title = `${on ? 'Leave full screen' : 'Full screen building'} (F)`;
    ui.fullscreen.querySelector('.icon').dataset.icon = on ? 'minimize' : 'maximize';
    if (api && on && !doc.fullscreenElement) root.requestFullscreen().catch(() => {});
    if (api && !on && doc.fullscreenElement) doc.exitFullscreen().catch(() => {});
  }
  ui.fullscreen.addEventListener('click', () => setFull(!full()));
  doc.addEventListener('fullscreenchange', () => {
    if (!doc.fullscreenElement && full()) setFull(false); // Escape or the browser's own button
  });
  doc.addEventListener('keydown', (event) => {
    if (!isFullscreenKey(event)) return;
    event.preventDefault();
    setFull(!full());
  });

  show();
  return { get layout() { return { ...layout }; }, setFull, get full() { return full(); } };
}
