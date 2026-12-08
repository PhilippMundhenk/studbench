import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixDuration, withDuration } from '../../public/js/webm-duration.js';

const el = (id, data) => {
  const idBytes = [];
  for (let v = id; v > 0; v = Math.floor(v / 256)) idBytes.unshift(v % 256);
  return [...idBytes, 0x80 | data.length, ...data];
};
const UNKNOWN = [0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff];
const header = el(0x1a45dfa3, el(0x4282, [0x77, 0x65, 0x62, 0x6d])); // DocType "webm"
const info = (extra = []) => el(0x1549a966, [...el(0x2ad7b1, [0x0f, 0x42, 0x40]), ...extra]); // TimecodeScale 1,000,000
const cluster = [0x1f, 0x43, 0xb6, 0x75, ...UNKNOWN, 0xe7, 0x81, 0x00];
const webm = (segmentSize, ...children) => new Uint8Array([...header, 0x18, 0x53, 0x80, 0x67, ...segmentSize, ...children.flat()]);

/** The Duration in a WebM, read back by walking to it. */
function durationOf(bytes) {
  const at = bytes.findIndex((b, i) => b === 0x44 && bytes[i + 1] === 0x89 && bytes[i + 2] === 0x88);
  return at < 0 ? null : new DataView(bytes.buffer, bytes.byteOffset + at + 3, 8).getFloat64(0);
}

test('a WebM without a Duration gets one in its Info, in TimecodeScale units (ms)', () => {
  const out = withDuration(webm(UNKNOWN, info(), cluster), 4000);
  assert.equal(durationOf(out), 4000);
  assert.equal(out.length, webm(UNKNOWN, info(), cluster).length + 11 + 7); // Duration element, 8-byte Info size
  assert.deepEqual([...out.slice(-cluster.length)], cluster); // the frames are untouched
});

test('a Duration already there is set; a known Segment size grows with the Info', () => {
  const zero = [0x44, 0x89, 0x88, 0, 0, 0, 0, 0, 0, 0, 0];
  assert.equal(durationOf(withDuration(webm(UNKNOWN, info(zero), cluster), 2500)), 2500);
  const body = [...info(), ...cluster.slice(0, 4), 0x81, 0x00];
  const sized = webm([0x01, 0, 0, 0, 0, 0, 0, body.length], body);
  const out = withDuration(sized, 1000);
  assert.equal(durationOf(out), 1000);
  const segAt = header.length + 4;
  assert.equal(out[segAt + 7], body.length + 18);
  // a Segment size of one byte cannot grow in place: unchanged
  const small = webm([0x80 | body.length], body);
  assert.equal(withDuration(small, 1000), small);
});

test('anything that is not such a WebM comes back unchanged', async () => {
  const other = new Uint8Array([1, 2, 3]);
  assert.equal(withDuration(other, 1), other);
  const noSegment = new Uint8Array(header);
  assert.equal(withDuration(noSegment, 1), noSegment);
  const noInfo = webm(UNKNOWN, cluster);
  assert.equal(withDuration(noInfo, 1), noInfo);
  const fourByte = webm(UNKNOWN, info([0x44, 0x89, 0x84, 0, 0, 0, 0]), cluster);
  assert.equal(withDuration(fourByte, 1), fourByte);
  const mp4 = new Blob(['x'], { type: 'video/mp4' });
  assert.equal(await fixDuration(mp4, 1), mp4);
  const fixed = await fixDuration(new Blob([webm(UNKNOWN, info(), cluster)], { type: 'video/webm' }), 3000);
  assert.equal(durationOf(new Uint8Array(await fixed.arrayBuffer())), 3000);
});
