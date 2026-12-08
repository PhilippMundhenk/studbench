// "Save as PNG" (#35): a small panel with the size (1x, 2x) and the background (plain,
// transparent); the picture itself is made by the scene (scene.js capture).
import { ldrFileName } from './ldraw-io.js';

/** The pixel size text for a view of width x height at a scale. */
export function sizeText(width, height, scale) {
  return `The picture will be about ${Math.round(width * scale)} × ${Math.round(height * scale)} pixels.`;
}

export function initPicture(app, ui) {
  const choice = (name) => ui.panel.querySelector(`input[name="${name}"]:checked`).value;
  const say = (text, kind = 'info') => {
    ui.status.textContent = text;
    ui.status.dataset.state = kind;
  };
  function showSize() {
    const canvas = app.view.renderer.domElement;
    ui.size.textContent = sizeText(canvas.clientWidth, canvas.clientHeight, Number(choice('picture-scale')));
  }
  ui.panel.addEventListener('change', showSize);
  ui.open.addEventListener('click', () => {
    ui.panel.hidden = false;
    say('');
    showSize();
    ui.save.focus();
  });
  ui.close.addEventListener('click', () => {
    ui.panel.hidden = true;
    ui.open.focus();
  });
  ui.save.addEventListener('click', async () => {
    ui.save.disabled = true;
    try {
      const ghost = app.editor.state.ghost;
      const wanted = Number(choice('picture-scale'));
      const { blob, width, height, scale } = await app.view.capture({
        scale: wanted,
        transparent: choice('picture-background') === 'transparent',
        hide: ghost ? [ghost] : [],
      });
      const fileName = ldrFileName(ui.name.value, 'png');
      app.files.download(blob, fileName, 'image/png');
      say(`Saved ${fileName}, ${width} × ${height} pixels.${scale < wanted ? ' This is the largest size your graphics card allows.' : ''}`);
    } catch (err) {
      say(err.message, 'error');
    } finally {
      ui.save.disabled = false;
    }
  });
}
