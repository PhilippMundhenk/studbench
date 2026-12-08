import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recorderType, recordTurn, turnPlan } from '../../public/js/turntable.js';

test('the first video format the browser can record is chosen', () => {
  assert.equal(recorderType(undefined), null);
  assert.equal(recorderType({}), null);
  assert.equal(recorderType({ isTypeSupported: () => false }), null);
  assert.equal(recorderType({ isTypeSupported: (t) => t === 'video/mp4' }).ext, 'mp4');
  assert.deepEqual(recorderType({ isTypeSupported: () => true }), { mime: 'video/webm;codecs=vp9', type: 'video/webm', ext: 'webm' });
});

test('a turn has whole frames that add up to 360 degrees', () => {
  const { count, step } = turnPlan(4, 30);
  assert.equal(count, 120);
  assert.ok(Math.abs(count * step - 2 * Math.PI) < 1e-9);
  assert.equal(turnPlan(0, 30).count, 1);
});

function fakeRecorder(log) {
  return class {
    constructor(stream, options) {
      this.options = options;
      log.push(['new', options.mimeType]);
    }
    start() { log.push(['start']); }
    stop() {
      log.push(['stop']);
      this.ondataavailable({ data: { size: 3 } });
      this.ondataavailable({ data: { size: 0 } });
      this.onstop();
    }
  };
}

test('one turn is recorded frame by frame and the angle adds up', async () => {
  const log = [];
  const angles = [];
  const progress = [];
  const track = { requestFrame: () => log.push(['frame']) };
  const canvas = { captureStream: (fps) => { log.push(['capture', fps]); return { getVideoTracks: () => [track] }; } };
  const blob = await recordTurn({
    canvas, seconds: 1, fps: 4, type: { mime: 'video/webm', type: 'video/webm' }, MR: fakeRecorder(log),
    rotate: (a) => angles.push(a), wait: async (ms) => log.push(['wait', ms]), onProgress: (f) => progress.push(f),
  });
  assert.equal(blob.type, 'video/webm');
  assert.deepEqual(log.slice(0, 3), [['capture', 0], ['new', 'video/webm'], ['start']]);
  assert.equal(log.filter(([n]) => n === 'frame').length, 4);
  assert.deepEqual(log.filter(([n]) => n === 'wait').map(([, ms]) => ms), [250, 250, 250, 250]);
  assert.equal(angles.length, 3); // the first frame is the view as it is
  assert.ok(Math.abs(angles.reduce((a, b) => a + b, 0) + Math.PI / 2 - 2 * Math.PI) < 1e-9);
  assert.deepEqual(progress, [0.25, 0.5, 0.75, 1]);
  assert.equal(log.at(-1)[0], 'stop');
});

test('a recorder that fails rejects; a track without requestFrame still works', async () => {
  class Failing {
    start() {}
    stop() { this.onerror({ error: new Error('boom') }); }
  }
  const canvas = { captureStream: () => ({ getVideoTracks: () => [{}] }) };
  await assert.rejects(recordTurn({ canvas, seconds: 1, fps: 1, type: { mime: 'x', type: 'x' }, MR: Failing, rotate: () => {}, wait: async () => {} }), /boom/);
  class Silent {
    start() {}
    stop() { this.onerror({}); }
  }
  await assert.rejects(recordTurn({ canvas, seconds: 1, fps: 1, type: { mime: 'x', type: 'x' }, MR: Silent, rotate: () => {}, wait: async () => {} }), /could not record/);
});
