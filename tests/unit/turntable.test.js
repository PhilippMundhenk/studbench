import { test } from 'node:test';
import assert from 'node:assert/strict';
import { angleAt, recorderType, recordTurn } from '../../public/js/turntable.js';

test('the first video format the browser can record is chosen', () => {
  assert.equal(recorderType(undefined), null);
  assert.equal(recorderType({}), null);
  assert.equal(recorderType({ isTypeSupported: () => false }), null);
  assert.equal(recorderType({ isTypeSupported: (t) => t === 'video/mp4' }).ext, 'mp4');
  assert.deepEqual(recorderType({ isTypeSupported: () => true }), { mime: 'video/webm;codecs=vp9', type: 'video/webm', ext: 'webm' });
});

test('the view turns with the time that passed, exactly once (#110)', () => {
  assert.equal(angleAt(0, 4), 0);
  assert.equal(angleAt(2, 4), Math.PI);
  assert.equal(angleAt(9, 4), 2 * Math.PI);
  assert.equal(angleAt(-1, 4), 0);
});

function fakeRecorder(log) {
  return class {
    constructor(stream, options) {
      this.options = options;
      this.state = 'inactive';
      log.push(['new', options.mimeType]);
    }
    start(slice) { this.state = 'recording'; log.push(['start', slice]); }
    stop() {
      this.state = 'inactive';
      log.push(['stop']);
      this.ondataavailable({ data: new Blob(['abc']) });
      this.ondataavailable({ data: { size: 0 } });
      this.onstop();
    }
  };
}

test('one turn is recorded at a fixed frame rate, time-based, and the angles add up to 360 degrees', async () => {
  const log = [];
  const angles = [];
  const progress = [];
  let clock = 0;
  const track = { requestFrame: () => log.push(['frame']), stop: () => log.push(['track stop']) };
  const canvas = { captureStream: (fps) => { log.push(['capture', fps]); return { getVideoTracks: () => [track] }; } };
  const blob = await recordTurn({
    canvas, seconds: 1, fps: 4, type: { mime: 'video/webm', type: 'video/webm' }, MR: fakeRecorder(log),
    rotate: (a) => angles.push(a), wait: async (ms) => { clock += ms * 1.5; }, now: () => clock, onProgress: (f) => progress.push(f),
  });
  assert.equal(blob.type, 'video/webm'); // not a real WebM: returned as it is
  assert.deepEqual(log.slice(0, 3), [['capture', 4], ['new', 'video/webm'], ['start', 250]]);
  assert.ok(Math.abs(angles.reduce((a, b) => a + b, 0) - 2 * Math.PI) < 1e-9);
  assert.equal(progress.at(-1), 1);
  assert.ok(progress.every((f, i) => i === 0 || f >= progress[i - 1]));
  assert.deepEqual(log.slice(-2), [['track stop'], ['stop']]);
});

test('a recorder that fails rejects; no MediaRecorder says so; a track without requestFrame still works', async () => {
  class Failing {
    start() { this.state = 'recording'; }
    stop() { this.onerror({ error: new Error('boom') }); }
  }
  let t = 0;
  const opts = { seconds: 1, fps: 1, type: { mime: 'x', type: 'x' }, rotate: () => {}, wait: async () => { t += 1000; }, now: () => t };
  const canvas = { captureStream: () => ({ getVideoTracks: () => [{}] }) };
  await assert.rejects(recordTurn({ ...opts, canvas, MR: Failing }), /boom/);
  class Silent {
    start() { this.state = 'recording'; }
    stop() { this.onerror({}); }
  }
  await assert.rejects(recordTurn({ ...opts, canvas, MR: Silent }), /could not record/);
  await assert.rejects(recordTurn({ ...opts, canvas, MR: undefined }), /cannot record video/);
});
