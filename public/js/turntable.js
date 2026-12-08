// The turntable (#48): the view turns once around the model, to look at it (Spin) or to save as a
// short video. The video is recorded in the browser with MediaRecorder from the canvas: no library,
// nothing to download, WebM (or MP4 where that is all the browser has). The recording runs in real
// time, one frame per step of the turn, so a 4 second video takes 4 seconds.
import { ldrFileName } from './ldraw-io.js';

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

/** How many frames a turn of `seconds` at `fps` has, and the angle between two of them. */
export function turnPlan(seconds, fps) {
  const count = Math.max(1, Math.round(seconds * fps));
  return { count, step: (2 * Math.PI) / count };
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/**
 * Records one turn. `rotate(angle)` turns the view (and draws it); the canvas is read frame by
 * frame (`captureStream(0)` and `requestFrame`), so a slow frame never repeats the picture.
 * Resolves to the video as a Blob.
 */
export async function recordTurn({ canvas, rotate, seconds = 4, fps = 30, type, MR = globalThis.MediaRecorder, wait = sleep, onProgress = () => {} }) {
  const { count, step } = turnPlan(seconds, fps);
  const stream = canvas.captureStream(0);
  const track = stream.getVideoTracks()[0];
  const recorder = new MR(stream, { mimeType: type.mime, videoBitsPerSecond: 4_000_000 });
  const chunks = [];
  recorder.ondataavailable = (event) => { if (event.data?.size) chunks.push(event.data); };
  const finished = new Promise((done, fail) => {
    recorder.onstop = () => done(new Blob(chunks, { type: type.type }));
    recorder.onerror = (event) => fail(event.error ?? new Error('The browser could not record the video.'));
  });
  recorder.start();
  try {
    for (let i = 0; i < count; i += 1) {
      if (i > 0) rotate(step);
      track.requestFrame?.();
      onProgress((i + 1) / count);
      await wait(1000 / fps);
    }
  } finally {
    recorder.stop();
  }
  return finished;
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
    ui.spin.textContent = on ? 'Stop spinning' : 'Spin the view';
    ui.spin.setAttribute('aria-pressed', String(on));
  };
  if (!type) {
    ui.save.disabled = true;
    say('This browser cannot record video. Spin the view to look at the model, or save pictures from other angles with Save as PNG.');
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
    say('Recording... the view turns once; please wait.');
    try {
      const blob = await app.view.recordTurn({
        seconds: seconds(),
        type,
        hide: app.editor.state.ghost ? [app.editor.state.ghost] : [],
        onProgress: (fraction) => { ui.progress.value = fraction; },
      });
      const fileName = ldrFileName(ui.name.value, type.ext);
      app.files.download(blob, fileName, type.type);
      say(`Saved ${fileName}, a ${seconds()} second turn.`);
    } catch (err) {
      say(err.message, 'error');
    } finally {
      ui.progress.hidden = true;
      ui.spin.disabled = false;
      ui.save.disabled = !type;
    }
  });
}
