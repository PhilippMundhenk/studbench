// Entry point: theme, configuration, then the 3D view. window.studbench exposes the parts the
// browser tests and later modules need.
import { loadConfig, safeUrl } from './config.js';
import { effectiveTheme, readTheme, storeTheme } from './theme.js';
import { createScene, hasWebGL } from './scene.js';
import { cameraAction } from './keys.js';
import { initLibrary } from './library-panel.js';
import { createEditor } from './editor.js';
import { COLOURS, PARTS } from './palette.js';
import { initFiles } from './files.js';
import { initExports } from './exports.js';
import { initUsedOwned } from './used-owned.js';
import { initPicture } from './picture.js';

const app = { ready: false, config: null, warnings: [], view: null, library: null, editor: null, files: null };
window.studbench = app;

const root = document.documentElement;
const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
const themeSelect = document.getElementById('theme');

function sceneColors() {
  const style = getComputedStyle(root);
  return {
    background: style.getPropertyValue('--scene-bg').trim(),
    baseplate: style.getPropertyValue('--baseplate').trim(),
  };
}

function applyTheme(choice) {
  root.dataset.theme = choice;
  root.dataset.effectiveTheme = effectiveTheme(choice, darkQuery.matches);
  themeSelect.value = choice;
  if (app.view) app.view.setColors(sceneColors());
}

applyTheme(readTheme(localStorage));
themeSelect.addEventListener('change', () => {
  storeTheme(localStorage, themeSelect.value);
  applyTheme(themeSelect.value);
});
darkQuery.addEventListener('change', () => applyTheme(root.dataset.theme));

const { config, warnings } = await loadConfig();
app.config = config;
app.warnings = warnings;
for (const warning of warnings) console.warn(warning);

const studstash = safeUrl(config.studstashUrl);
if (studstash) {
  const link = document.getElementById('studstash-link');
  link.href = studstash;
  link.hidden = false;
}

if (hasWebGL()) {
  app.view = createScene(document.getElementById('scene'), sceneColors());
  document.getElementById('reset-view').addEventListener('click', () => app.view.resetView());
  const $ = (id) => document.getElementById(id);
  $('part-select').replaceChildren(...PARTS.map((p) => new Option(`${p.name} (${p.part.replace('.dat', '')})`, p.part)));
  $('colour-select').replaceChildren(...COLOURS.map((c) => new Option(c.name, String(c.code))));
  $('part-select').value = '3001.dat';
  app.editor = createEditor(app.view, () => app.library, {
    part: $('part-select'),
    colour: $('colour-select'),
    add: $('add-part'),
    rotate: $('rotate-part'),
    remove: $('delete-part'),
    status: $('edit-status'),
    ghost: $('ghost-status'),
    list: $('parts-items'),
    count: $('parts-count'),
  });
  app.files = initFiles(app, {
    name: $('model-name'),
    author: $('author-name'),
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
    dropArea: $('workspace'),
  });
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
    name: $('model-name'),
  });
  document.addEventListener('keydown', (event) => {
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
app.ready = true;
root.dataset.ready = 'true';
await initLibrary(app);
