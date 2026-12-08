// Entry point: theme, configuration, then the 3D view. window.studbench exposes the parts the
// browser tests and later modules need.
import { loadConfig, safeUrl } from './config.js';
import { effectiveTheme, readTheme, storeTheme } from './theme.js';
import { createScene, hasWebGL } from './scene.js';
import { cameraAction } from './keys.js';
import { initLibrary } from './library-panel.js';

const app = { ready: false, config: null, warnings: [], view: null, library: null };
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
  document.addEventListener('keydown', (event) => {
    const action = cameraAction(event);
    if (!action) return;
    event.preventDefault();
    app.view.apply(action);
  });
} else {
  document.getElementById('no-webgl').hidden = false;
  document.getElementById('hint').hidden = true;
  document.getElementById('reset-view').hidden = true;
}
app.ready = true;
root.dataset.ready = 'true';
await initLibrary(app);
