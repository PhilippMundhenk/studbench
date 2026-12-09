// The turntable (#48): the view turns once around the model, to look at it (Spin) or to save as a
// short video. The video is recorded in the browser with MediaRecorder from the canvas: no library,
// nothing to download, WebM (or MP4 where that is all the browser has). The recording runs in real
// time at a fixed frame rate, so a 4 second video takes 4 seconds (#110).
import { ldrFileName } from './ldraw-io.js';
import { fixDuration } from './webm-duration.js';
import { t } from './i18n.js';

const TYPES = [
  { mime: 'video/webm;codecs=vp9', type: 'video/webm', ext: 'webm' },
  { mime: 'video/webm;codecs=vp8', type: 'video/webm', ext: 'webm' },
  { mime: 'video/webm', type: 'video/webm', ext: 'webm' },
  { mime: 'video/mp4', type: 'video/mp4', ext: 'mp4' },
];

/** The first video format the browser can record, or null. */
export function recorderType(MR = globalThis.MediaRecorder) {
  if (typeof MR?.isTypeSupported !== 'function') return null;
  return TYPES.find((t) => MR.isTypeSupported(t.mime)) ?? null;
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/** The angle of the view after `elapsed` of `total` seconds: one full turn, never more. */
export const angleAt = (elapsed, total) => (2 * Math.PI * Math.min(1, Math.max(0, elapsed / total)));

/**
 * Records one turn (#110). The canvas is captured at a fixed frame rate (`captureStream(fps)`) while a loop
 * turns the view by the time that has passed and draws it, frame after frame, so the video always moves and
 * makes exactly one turn in `seconds`, even when frames are slow. `rotate(delta)` turns the view by an angle
 * and draws it. The recorder stops after the last frame; the WebM then gets its duration (webm-duration.js),
 * which MediaRecorder leaves out. Resolves to the video as a Blob.
 */
export async function recordTurn({ canvas, rotate, seconds = 4, fps = 30, type, MR = globalThis.MediaRecorder, wait = sleep, now = () => performance.now(), onProgress = () => {} }) {
  if (typeof MR !== 'function') throw new Error(t('turntable.no_recorder'));
  const stream = canvas.captureStream(fps);
  const track = stream.getVideoTracks()[0];
  const recorder = new MR(stream, { mimeType: type.mime, videoBitsPerSecond: 4_000_000 });
  const chunks = [];
  recorder.ondataavailable = (event) => { if (event.data?.size) chunks.push(event.data); };
  const finished = new Promise((done, fail) => {
    recorder.onstop = () => done(new Blob(chunks, { type: type.type }));
    recorder.onerror = (event) => fail(event.error ?? new Error(t('turntable.record_failed')));
  });
  rotate(0);
  recorder.start(250);
  const t0 = now();
  let angle = 0;
  try {
    for (;;) {
      const elapsed = (now() - t0) / 1000;
      const next = angleAt(elapsed, seconds);
      rotate(next - angle);
      angle = next;
      track?.requestFrame?.();
      onProgress(Math.min(1, elapsed / seconds));
      if (elapsed >= seconds) break;
      await wait(1000 / fps);
    }
    await wait(2000 / fps); // the last frame reaches the recorder
  } finally {
    track?.stop?.();
    if (recorder.state !== 'inactive') recorder.stop();
  }
  const ms = now() - t0;
  return fixDuration(await finished, Math.min(ms, seconds * 1000 + 2000 / fps));
}

export function initTurntable(app, ui, MR = globalThis.MediaRecorder) {
  const type = recorderType(MR);
  const say = (text, kind = 'info') => {
    ui.status.textContent = text;
    ui.status.dataset.state = kind;
  };
  const seconds = () => Number(ui.panel.querySelector('input[name="turntable-length"]:checked').value);
  const showSpin = () => {
    const on = app.view.spinning;
    ui.spin.querySelector('.label').textContent = on ? t('turntable.stop_spinning') : t('turntable.spin_view');
    ui.spin.querySelector('.icon').dataset.icon = on ? 'x' : 'play';
    ui.spin.setAttribute('aria-pressed', String(on));
  };
  if (!type) {
    ui.save.disabled = true;
    say(t('turntable.no_video'));
  }
  document.addEventListener('studbench-spin', showSpin);
  ui.open.addEventListener('click', () => {
    ui.panel.hidden = false;
    ui.spin.focus();
  });
  ui.close.addEventListener('click', () => {
    app.view.setSpin(false);
    ui.panel.hidden = true;
    ui.open.focus();
  });
  ui.spin.addEventListener('click', () => app.view.setSpin(!app.view.spinning));
  showSpin();
  ui.save.addEventListener('click', async () => {
    ui.save.disabled = true;
    ui.spin.disabled = true;
    ui.progress.hidden = false;
    ui.progress.value = 0;
    say(t('turntable.recording'));
    try {
      const blob = await app.view.recordTurn({
        seconds: seconds(),
        type,
        hide: app.editor.state.ghost ? [app.editor.state.ghost] : [],
        onProgress: (fraction) => { ui.progress.value = fraction; },
      });
      const fileName = ldrFileName(ui.name.value, type.ext);
      app.files.download(blob, fileName, type.type);
      say(t('turntable.saved', { name: fileName, seconds: seconds() }));
    } catch (err) {
      say(err.message, 'error');
    } finally {
      ui.progress.hidden = true;
      ui.spin.disabled = false;
      ui.save.disabled = !type;
    }
  });
}
