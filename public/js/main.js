// Entry point: theme, configuration, then the 3D view. window.studbench exposes the parts the
// browser tests and later modules need.
import { loadConfig, safeUrl } from './config.js';
import { effectiveTheme, readTheme, storeTheme } from './theme.js';
import { createScene, hasWebGL } from './scene.js';
import { cameraAction } from './keys.js';
import { initLibrary } from './library-panel.js';
import { createEditor } from './editor.js';
import { MAX_FILE_BYTES, initFiles } from './files.js';
import { initExports } from './exports.js';
import { initUsedOwned } from './used-owned.js';
import { initStudstashLive } from './studstash-live.js';
import { initStudstashAddress } from './studstash-address.js';
import { initPicture } from './picture.js';
import { initTurntable } from './turntable.js';
import { qualityFor, readNicer, writeNicer } from './lighting.js';
import { readHaptics, tick, writeHaptics } from './haptics.js';
import { initStability } from './stability-panel.js';
import { initBaseplate } from './baseplate-panel.js';
import { initInstructions } from './instructions-panel.js';
import { initBuildYourself } from './build-yourself.js';
import { initOpenLink } from './open-link.js';
import { decodeText } from './studio-import.js';
import { createPalette } from './palette-panel.js';
import { createPaletteDrag } from './palette-drag.js';
import { createHistory, historyAction } from './history.js';
import { createProfiles } from './profiles-panel.js';
import { createPin, initPinPanel, pinRequired } from './pin.js';
import { createShared } from './shared.js';
import { readProfiles, writeProfiles } from './profiles.js';
import { initGallery } from './gallery-panel.js';
import { initLiveReload } from './live-reload.js';
import { initAiChat } from './ai-chat.js';
import { initPwa } from './pwa.js';
import { initA11y } from './a11y.js';
import { createBack, initMenus } from './menus.js';
import { initGestureHelp } from './gesture-help.js';
import { initLayout } from './layout.js';
import { SHEET_QUERY, initSheet } from './sheet.js';
import { createAsk } from './ask.js';
import { initKidsFeedback } from './kids-feedback.js';
import { applyMode } from './mode.js';
import { pickLanguage, readLanguage, setLanguage, t, translatePage, writeLanguage } from './i18n.js';
import { loadPartWords } from './part-names.js';

const app = { ready: false, config: null, warnings: [], view: null, library: null, editor: null, files: null };
window.studbench = app;

const root = document.documentElement;
const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
const themeSelect = document.getElementById('theme');

function sceneColors() {
  const style = getComputedStyle(root);
  return {
    background: style.getPropertyValue('--scene-bg').trim(),
  };
}

function applyTheme(choice) {
  root.dataset.theme = choice;
  root.dataset.effectiveTheme = effectiveTheme(choice, darkQuery.matches);
  themeSelect.value = choice;
  if (app.view) app.view.setColors(sceneColors());
}

applyTheme(readTheme(localStorage));

// the interface language (#99): the profile's choice, else the browser's; set before anything shows
// a text. A new choice reloads the page, so every text, also the ones the modules made, follows it.
const languageSelect = document.getElementById('language');
const profileId = () => app.profiles?.active?.id ?? readProfiles(localStorage).active;
const languageChoice = () => readLanguage(localStorage, profileId());
app.language = await setLanguage(pickLanguage(languageChoice(), navigator.languages ?? [navigator.language]));
await loadPartWords(app.language); // part and colour names in that language (#98)
translatePage();
languageSelect.value = languageChoice();
languageSelect.addEventListener('change', () => {
  app.files?.saveCurrent();
  writeLanguage(localStorage, profileId(), languageSelect.value);
  location.reload();
});
// another profile with another language
document.addEventListener('studbench-kids', () => {
  const next = pickLanguage(languageChoice(), navigator.languages ?? [navigator.language]);
  languageSelect.value = languageChoice();
  if (app.ready && next !== app.language) location.reload();
});
themeSelect.addEventListener('change', () => {
  storeTheme(localStorage, themeSelect.value);
  applyTheme(themeSelect.value);
});
darkQuery.addEventListener('change', () => applyTheme(root.dataset.theme));

const { config, warnings } = await loadConfig();
app.config = config;
app.warnings = warnings;
for (const warning of warnings) console.warn(warning);
applyMode(config);

const studstash = safeUrl(config.studstashUrl);
if (studstash) {
  const link = document.getElementById('studstash-link');
  link.href = studstash;
  link.hidden = false;
}

if (hasWebGL()) {
  app.view = createScene(document.getElementById('scene'), sceneColors());
  document.getElementById('reset-view').addEventListener('click', () => app.view.resetView());
  // the view follows the build (#219): Reset view shows when following is paused, and starts it again
  document.addEventListener('studbench-follow', (event) => {
    const reset = document.getElementById('reset-view');
    reset.dataset.follow = event.detail.on ? 'on' : 'off';
    const words = t(event.detail.on ? 'page.reset_view' : 'page.reset_view_follow');
    reset.setAttribute('aria-label', words);
    reset.title = event.detail.on ? t('page.reset_view_home') : t('page.reset_view_follow_home');
    reset.querySelector('.label').textContent = words;
  });
  const $ = (id) => document.getElementById(id);
  const picked = { get value() { return app.palette.part; } };
  // the app's own questions (#109); never the browser's confirm() or prompt()
  app.ask = createAsk({
    dialog: $('ask'), title: $('ask-title'), text: $('ask-text'), picture: $('ask-picture'), icon: $('ask-icon'),
    input: $('ask-input'), inputLabel: $('ask-label'), ok: $('ask-ok'), okLabel: $('ask-ok-label'), cancel: $('ask-cancel'), cancelLabel: $('ask-cancel-label'),
  });
  /** A picture of the view for a question about the whole model ('' when it cannot be made). */
  app.snapshot = async () => {
    try {
      return URL.createObjectURL((await app.view.capture({ scale: 1, hide: app.editor.state.ghost ? [app.editor.state.ghost] : [] })).blob);
    } catch {
      return '';
    }
  };
  app.pin = createPin({
    required: () => pinRequired(config),
    ask: initPinPanel({ panel: $('pin-panel'), input: $('pin-input'), ok: $('pin-ok'), cancel: $('pin-cancel'), status: $('pin-status') }),
  });
  app.shared = createShared({
    pinHeader: () => app.pin.header,
    raw: localStorage,
    session: sessionStorage,
    onStatus: (text) => { $('shared-status').textContent = text; $('shared-status').hidden = text === ''; $('gallery-refresh').hidden = app.shared.state === 'off'; },
    onNotice: (text) => { $('edit-status').textContent = text; $('edit-status').dataset.state = 'error'; },
  });
  if (config.sharedModels && await app.shared.start()) {
    await app.shared.reconcileProfiles(() => readProfiles(localStorage), (s) => writeProfiles(localStorage, s));
  }
  app.profiles = createProfiles(localStorage);
  await app.shared.syncProfile(app.profiles.active.id);
  app.profiles.storage = app.shared.wrap(app.profiles.storage, () => app.profiles.active.id);
  window.addEventListener('pagehide', () => { app.shared.unlock({ keepalive: true }); });
  app.editor = createEditor(app.view, () => app.library, {
    part: picked,
    colour: $('colour-select'),
    add: $('add-part'),
    rotate: $('rotate-part'),
    tip: $('tip-part'),
    remove: $('delete-part'),
    mirror: $('mirror-part'),
    paint: $('paint-part'),
    paintMenu: $('paint-menu'),
    copy: $('copy-part'),
    paste: $('paste-part'),
    group: $('group-part'),
    ungroup: $('ungroup-part'),
    status: $('edit-status'),
    ghost: $('ghost-status'),
    list: $('parts-items'),
    count: $('parts-count'),
    allow: (spec) => app.palette?.allow(spec) ?? '',
    autoSnap: () => app.profiles.kids,
    // the palette's tile is highlighted exactly while its part is being placed (#151)
    onMode: (mode, part) => app.palette?.showPlacing(part),
    back: () => back, // Back closes the paint picker (#152)
    // touch (#132): a short buzz where the device can, and the floating Undo after a delete
    haptic: (pattern) => tick(navigator, readHaptics(localStorage), pattern),
    undo: () => runHistory('undo'),
    // deleting needs no question, Undo brings it back (#109): the parts puff away and Undo pulses
    onDelete: (parts) => {
      const area = $('workspace').getBoundingClientRect();
      for (const p of parts.slice(0, 12)) {
        const on = app.editor.screenPoint(p.position);
        const at = { x: on.x - area.left, y: on.y - area.top }; // the view's coordinates, not the page's (#151)
        const puff = Object.assign(document.createElement('div'), { className: 'puff' });
        puff.style.left = `${at.x}px`;
        puff.style.top = `${at.y}px`;
        $('workspace').append(puff);
        puff.addEventListener('animationend', () => puff.remove());
        setTimeout(() => puff.remove(), 1000);
      }
      const undo = $('undo');
      undo.classList.remove('pulse');
      void undo.offsetWidth; // restart the animation
      undo.classList.add('pulse');
    },
  });
  // kids mode without words (#138): the ✗ shakes, a placed part pops
  initKidsFeedback({
    statuses: [$('edit-status'), $('ghost-status'), $('gallery-status'), $('pin-status'), $('build-status')],
    area: $('workspace'),
    model: app.editor.model,
    placing: () => app.editor.state.mode === 'placing',
    screenPoint: (position) => app.editor.screenPoint(position),
    // a ✗ without a ghost shows at the selected part (#151)
    signAt: () => {
      const part = app.editor.model.get(app.editor.state.selected);
      return part ? app.editor.screenPoint(part.position) : null;
    },
  });
  app.baseplate = initBaseplate(app, {
    open: $('baseplate-open'),
    panel: $('baseplate-panel'),
    now: $('baseplate-now'),
    sizes: $('baseplate-sizes'),
    width: $('baseplate-width'),
    depth: $('baseplate-depth'),
    colours: $('baseplate-colours'),
    none: $('baseplate-none'),
    parts: $('baseplate-parts'),
    outside: $('baseplate-outside'),
    select: $('baseplate-select'),
    status: $('baseplate-status'),
    close: $('baseplate-close'),
  });
  app.files = initFiles(app, {
    name: $('model-name'),
    author: $('author-name'),
    origin: $('model-origin'),
    status: $('edit-status'),
    newModel: $('file-new'),
    openFile: $('file-open'),
    file: $('file-input'),
    saveLdr: $('save-ldr'),
    saveMpd: $('save-mpd'),
    list: $('model-list'),
    listHint: $('model-list-hint'),
    keep: $('model-keep'),
    open: $('model-open'),
    remove: $('model-remove'),
    report: $('file-report'),
    reportTitle: $('file-report-title'),
    reportList: $('file-report-list'),
    reportClose: $('file-report-close'),
    reportCredit: $('file-report-credit'),
    reportLibrary: $('file-report-library'),
    dropArea: $('workspace'),
  }, app.profiles.storage);
  initGallery(app, {
    open: $('gallery-open'),
    panel: $('gallery-panel'),
    list: $('gallery-list'),
    empty: $('gallery-empty'),
    keep: $('gallery-keep'),
    close: $('gallery-close'),
    refresh: $('gallery-refresh'),
    status: $('gallery-status'),
    name: $('model-name'),
  }, app.profiles.storage);
  app.profiles.init(app, {
    select: $('profile-select'),
    kids: $('kids-mode'),
    catalogueRow: $('kids-catalogue-row'),
    catalogue: $('kids-catalogue'),
    ownedRow: $('kids-owned-row'),
    owned: $('kids-owned'),
    name: $('profile-name'),
    add: $('profile-add'),
    remove: $('profile-remove'),
    status: $('profile-status'),
    badge: $('profile-badge'),
    panel: $('profiles-panel'),
    grid: $('profiles-grid'),
    close: $('profiles-close'),
  });
  // live reload of the open model (#147): an AI building through the MCP server shows up here by itself
  app.live = initLiveReload(app, { row: $('ai-kids-row'), box: $('ai-kids'), status: $('profile-status'), name: $('model-name'), notice: $('edit-status') });
  // "Design with AI" (#148): nothing shows unless config.json's ai.chat says the container has a chat server
  initAiChat(app, {
    open: $('ai-open'), panel: $('ai-panel'), log: $('ai-log'), form: $('ai-form'), input: $('ai-input'), send: $('ai-send'),
    stop: $('ai-stop'), fresh: $('ai-new'), status: $('ai-status'), where: $('ai-where'), settings: $('ai-settings'), env: $('ai-env'),
    provider: $('ai-provider'), endpoint: $('ai-endpoint'), model: $('ai-model'), models: $('ai-models'), modelsLink: $('ai-models-link'), key: $('ai-key'), keyClear: $('ai-key-clear'),
    save: $('ai-save'), settingsStatus: $('ai-settings-status'), note: $('ai-note'), close: $('ai-close'), name: $('model-name'),
  }).then((chat) => { app.aiChat = chat; });
  initTurntable(app, {
    open: $('turntable-open'),
    panel: $('turntable-panel'),
    spin: $('turntable-spin'),
    save: $('turntable-save'),
    close: $('turntable-close'),
    progress: $('turntable-progress'),
    status: $('turntable-status'),
    name: $('model-name'),
  });
  // nicer rendering (#48): soft shadows and environment light; on by default, off with the checkbox,
  // and the shadows go by themselves for very large models
  const nicer = $('nicer-look');
  nicer.checked = readNicer(localStorage);
  const phone = window.matchMedia('(max-width: 700px)');
  const look = () => app.view.setQuality(qualityFor({ enabled: nicer.checked, parts: app.editor.model.size, phone: phone.matches }));
  nicer.addEventListener('change', () => {
    writeNicer(localStorage, nicer.checked);
    look();
  });
  app.editor.model.subscribe(look);
  look();
  const haptics = $('haptics');
  haptics.checked = readHaptics(localStorage);
  haptics.addEventListener('change', () => writeHaptics(localStorage, haptics.checked));
  initExports(app, { name: $('model-name'), exportList: $('export-parts') });
  initPicture(app, {
    open: $('picture-open'),
    panel: $('picture-panel'),
    save: $('picture-save'),
    close: $('picture-close'),
    size: $('picture-size'),
    status: $('picture-status'),
    name: $('model-name'),
  });
  app.stability = initStability(app, {
    open: $('stability-open'),
    panel: $('stability-panel'),
    summary: $('stability-summary'),
    list: $('stability-list'),
    close: $('stability-close'),
  });
  app.instructions = initInstructions(app, {
    open: $('steps-open'),
    panel: $('steps-panel'),
    label: $('step-label'),
    prev: $('step-prev'),
    next: $('step-next'),
    list: $('step-parts'),
    split: $('step-split'),
    merge: $('step-merge'),
    earlier: $('step-earlier'),
    later: $('step-later'),
    auto: $('step-auto'),
    status: $('steps-status'),
    pdf: $('steps-pdf'),
    close: $('steps-close'),
    name: $('model-name'),
    author: $('author-name'),
  });
  // build a model with steps yourself (#146), also in kids mode
  app.build = initBuildYourself(app, {
    open: $('build-open'),
    panel: $('build-panel'),
    progress: $('build-progress'),
    list: $('build-parts'),
    done: $('build-done'),
    status: $('build-status'),
    close: $('build-close'),
  });
  initUsedOwned(app, {
    open: $('owned-open'),
    panel: $('owned-panel'),
    intro: $('owned-intro'),
    import: $('owned-import'),
    file: $('owned-file'),
    forget: $('owned-forget'),
    exportMissing: $('owned-export'),
    close: $('owned-close'),
    status: $('owned-status'),
    table: $('owned-table'),
    rows: $('owned-rows'),
    total: $('owned-total'),
    notes: $('owned-notes'),
    notesList: $('owned-notes-list'),
    subs: $('owned-subs'),
    subsList: $('owned-subs-list'),
    subsRest: $('owned-subs-rest'),
    subsApply: $('owned-subs-apply'),
    name: $('model-name'),
  });
  // the address itself can be edited when the server offers it (#185); not in the service mode
  initStudstashAddress(app, {
    box: $('studstash-address-box'),
    input: $('studstash-address'),
    locked: $('studstash-address-locked'),
    save: $('studstash-address-save'),
    test: $('studstash-address-test'),
    reload: $('studstash-address-reload'),
    status: $('studstash-address-status'),
  });
  // Studstash by address (#97): nothing happens without studstashUrl (or in the service mode)
  initStudstashLive(app, {
    open: $('owned-open'),
    box: $('studstash-box'),
    where: $('studstash-where'),
    tag: $('studstash-tag'),
    token: $('studstash-token'),
    load: $('studstash-load'),
    loaded: $('studstash-loaded'),
    status: $('studstash-status'),
    send: $('studstash-send'),
    name: $('model-name'),
  });
  app.palette = createPalette(app, {
    search: $('part-search'),
    category: $('part-category'),
    colour: $('colour-select'),
    grid: $('part-grid'),
    count: $('part-count'),
    empty: $('part-empty'),
    strict: $('part-strict'),
    note: $('strict-note'),
    source: $('part-source'),
    pictures: $('part-pictures'),
    failed: $('part-failed'),
    getLibrary: $('part-get-library'),
    palette: $('palette'),
    swatches: $('colour-swatches'),
    crumbs: $('kids-crumbs'),
    home: $('kids-home'),
    group: $('kids-group'),
    find: $('kids-find'),
  }, (part) => {
    // a tap on the tile of the part being placed stops placing (#132)
    const { state } = app.editor;
    if (state.mode === 'placing' && state.spec?.part === part) app.editor.donePlacing();
    else app.editor.startPlacing();
  });
  // a tile dragged into the view (#211): placing starts with its part, the ghost follows the finger
  // over the view and lifting puts the part there
  createPaletteDrag($('palette'), {
    onView: (x, y) => document.elementFromPoint(x, y) === $('scene'),
    start: (part, tile) => {
      const { state } = app.editor;
      if (!(state.mode === 'placing' && state.spec?.part === part)) tile.click();
      return app.editor.placingReady();
    },
    aim: (x, y) => app.editor.aimFrom(x, y),
    drop: (x, y) => app.editor.dropAt(x, y),
    cancel: () => app.editor.hideGhost(),
    sheet: () => matchMedia(SHEET_QUERY).matches, // the phone's bottom sheet: straight up into the view (#242)
  });
  // a new colour applies to the part being placed
  $('colour-select').addEventListener('change', () => {
    if (app.editor.state.mode === 'placing') app.editor.startPlacing();
  });
  app.history = createHistory(app.editor.model);
  const runHistory = (action) => {
    if (app.editor.state.mode === 'dragging') return;
    const text = app.history[action]();
    $('edit-status').textContent = text ? t(`main.${action}_done`, { what: text }) : t(`main.${action}_nothing`);
  };
  const syncHistory = () => {
    $('undo').disabled = !app.history.canUndo;
    $('redo').disabled = !app.history.canRedo;
    app.editor.bar.buttons.get('undo').disabled = !app.history.canUndo; // the context bar's Undo on touch (#215)
  };
  app.history.onChange(syncHistory);
  syncHistory();
  $('undo').addEventListener('click', () => runHistory('undo'));
  $('redo').addEventListener('click', () => runHistory('redo'));
  document.addEventListener('keydown', (event) => {
    const historyKey = historyAction(event);
    if (historyKey) {
      event.preventDefault();
      runHistory(historyKey);
      return;
    }
    if (app.editor.handleKey(event)) {
      event.preventDefault();
      return;
    }
    const action = cameraAction(event);
    if (!action) return;
    event.preventDefault();
    app.view.apply(action);
  });
} else {
  document.getElementById('no-webgl').hidden = false;
  document.getElementById('hint').hidden = true;
  document.getElementById('reset-view').hidden = true;
  for (const button of document.querySelectorAll('.toolbar button')) button.disabled = true;
}
const back = createBack(); // Back closes the open menu, drawer or gesture help (#139)
initMenus(document, back);
{
  const $ = (id) => document.getElementById(id);
  app.layout = initLayout(app, {
    back,
    toolbars: $('toolbars'),
    toolbarHide: $('toolbar-hide'),
    toolbarShow: $('toolbar-show'),
    palette: $('palette'),
    paletteHide: $('palette-hide'),
    paletteShow: $('palette-show'),
    footer: $('footer'),
    footerHide: $('footer-hide'),
    footerShow: $('footer-show'),
    about: $('about-panel'),
    aboutOpen: $('about-open'),
    aboutClose: $('about-close'),
    menuAbout: $('menu-about'),
    menuButton: document.querySelector('.menu summary'),
    menuClose: $('menu-close'),
    fullscreen: $('fullscreen'),
    buildBar: $('build-bar'),
    scene: $('scene'),
  });
  app.gestureHelp = initGestureHelp({ dialog: $('gesture-help'), close: $('gesture-close'), show: $('menu-gestures'), menuButton: document.querySelector('.menu summary'), scene: $('scene') }, {
    touch: window.matchMedia('(pointer: coarse)').matches,
    back,
  });
}
app.sheet = initSheet({ palette: document.getElementById('palette'), handle: document.getElementById('palette-handle'), workspace: document.getElementById('workspace') });
app.pwa = initPwa(app, { banner: document.getElementById('update-banner'), reload: document.getElementById('update-reload'), offline: document.getElementById('offline-note'), httpNote: document.getElementById('http-note') });
initA11y();
app.ready = true;
root.dataset.ready = 'true';
// a model named by the address, `?open=<file>` (#146): Studstash's "Open in Studbench"
if (app.files) {
  app.opening = initOpenLink(app, { fetchFn: (...args) => globalThis.fetch(...args), max: MAX_FILE_BYTES, decode: decodeText })
    .then((result) => { if (result) root.dataset.opened = result; return result; }, (err) => { console.error(err); root.dataset.opened = 'failed'; });
}
await initLibrary(app);
