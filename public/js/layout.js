// A bigger building area (#92): the toolbar, the parts palette and the footer can be hidden, each
// remembered per profile in this browser, and a full-screen building mode hides everything but the
// view and the build buttons, which float over it. Full screen uses the Fullscreen API where the
// browser has it and allows it; without it (iPhone Safari, a refusal) the page still hides its bars,
// so the mode works over plain http too. The footer's disclaimer and the LDraw licence stay one
// click away in the About panel (the ⓘ button in the bar, or the menu).
// Short and touch screens (#131): the footer starts as the ⓘ button there and in kids mode, and on
// tablets, foldables, short screens and in kids mode the page is compact: the bar and the file
// actions share one row and the build buttons float over the view, so the view keeps most of the screen.
import { isTyping } from './keys.js';
import { t } from './i18n.js';

export const LAYOUT_KEY = 'studbench.layout';
// footer null: not chosen yet, so it follows the screen and the mode (see showFooter)
export const DEFAULT_LAYOUT = Object.freeze({ toolbar: true, palette: true, footer: null });
// touch screens, short screens and phone-wide windows (#137): the footer starts as the ⓘ button
export const SMALL_QUERY = '(pointer: coarse), (max-height: 649px), (max-width: 700px)';
// tablets, foldables and short screens: the compact page
export const COMPACT_QUERY = '(min-width: 701px) and (pointer: coarse), (min-width: 701px) and (max-height: 649px)';
export const WIDE_QUERY = '(min-width: 701px)';

/** Whether the footer shows: the profile's choice, else not in kids mode or on a touch or short screen. */
export function showFooter(choice, { kids, small }) {
  return typeof choice === 'boolean' ? choice : !(kids || small);
}

/** Whether the page is compact: never in full screen; on tablets, foldables and short screens; in kids mode on all but phones. */
export function isCompact({ full, compact, wide, kids }) {
  return !full && (compact || (kids && wide));
}

/** The layout of a profile: { toolbar, palette, footer } (true = shown, footer null = automatic). */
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
  const media = (query) => doc.defaultView.matchMedia(query);
  const small = media(SMALL_QUERY);
  const compact = media(COMPACT_QUERY);
  const wide = media(WIDE_QUERY);
  const full = () => root.dataset.fullscreen === 'true';

  function show() {
    const kids = root.dataset.kids === 'true';
    const footer = showFooter(layout.footer, { kids, small: small.matches });
    root.dataset.compact = String(isCompact({ full: full(), compact: compact.matches, wide: wide.matches, kids }));
    root.dataset.toolbar = String(layout.toolbar);
    root.dataset.palette = String(layout.palette);
    root.dataset.footer = String(footer);
    ui.toolbars.hidden = !layout.toolbar;
    ui.toolbarShow.hidden = layout.toolbar;
    ui.palette.hidden = !layout.palette;
    ui.paletteShow.hidden = layout.palette;
    ui.footer.hidden = !footer;
    ui.aboutOpen.hidden = footer;
    ui.footerShow.hidden = footer;
  }
  for (const query of [small, compact, wide]) query.addEventListener('change', show);
  // the panels over the view keep clear of the build buttons that float over it in the compact page
  if (ui.buildBar && typeof doc.defaultView.ResizeObserver === 'function') {
    new doc.defaultView.ResizeObserver(() => root.style.setProperty('--build-h', `${ui.buildBar.offsetHeight}px`)).observe(ui.buildBar);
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
  // the menu drawer: it closes with its ✕, Escape, its ☰ button, a tap outside it and Back (#139)
  const menu = ui.menuButton.closest('details');
  const closeMenu = () => {
    menu.open = false;
    ui.menuButton.focus();
  };
  const shut = () => { menu.open = false; };
  ui.menuClose.addEventListener('click', closeMenu);
  doc.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && menu.open) closeMenu();
  });
  menu.addEventListener('toggle', () => (menu.open ? ui.back?.opened(shut) : ui.back?.closed(shut)));
  // a tap outside closes it; not one in a panel or question the menu opened (the PIN, a ✓/✗ question).
  // A tap on the 3D view only closes it: it does not also place, select or turn.
  doc.addEventListener('pointerdown', (event) => {
    if (!menu.open || menu.contains(event.target) || event.target.closest?.('.panel-card, dialog')) return;
    shut();
    if (event.target === ui.scene) event.stopPropagation();
  }, true);

  // full screen
  const api = typeof root.requestFullscreen === 'function' && doc.fullscreenEnabled !== false;
  function setFull(on) {
    root.dataset.fullscreen = String(on);
    show();
    ui.fullscreen.setAttribute('aria-pressed', String(on));
    const label = on ? t('layout.leave_full') : t('layout.full');
    ui.fullscreen.setAttribute('aria-label', label);
    ui.fullscreen.title = on ? t('layout.full_title_leave') : t('layout.full_title');
    ui.fullscreen.querySelector('.icon').dataset.icon = on ? 'minimize' : 'maximize';
    if (api && on && !doc.fullscreenElement) root.requestFullscreen().catch(Boolean); // refused: the page hides its bars anyway
    if (api && !on && doc.fullscreenElement) doc.exitFullscreen().catch(Boolean); // refused: the page hides its bars anyway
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
  return { setFull };
}
