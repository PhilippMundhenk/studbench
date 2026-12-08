// The duration of a WebM recording (#110). MediaRecorder writes WebM while it records, so the file has
// no Duration element: players then show no length, or stop early. This adds one to the Segment's Info
// (written from the EBML layout; no library). Pure, tested in node.

const EBML = 0x1a45dfa3;
const SEGMENT = 0x18538067;
const INFO = 0x1549a966;
const TIMECODE_SCALE = 0x2ad7b1;
const DURATION = 0x4489;
const CLUSTER = 0x1f43b675;

/** An element ID at `at`: { id, length }, or null. */
function readId(bytes, at) {
  const first = bytes[at];
  if (first === undefined || first === 0) return null;
  const length = Math.clz32(first) - 23; // 1 to 4 bytes
  if (length > 4 || at + length > bytes.length) return null;
  let id = 0;
  for (let i = 0; i < length; i += 1) id = id * 256 + bytes[at + i];
  return { id, length };
}

/** A size at `at`: { value, length, unknown }, or null. */
function readSize(bytes, at) {
  const first = bytes[at];
  if (first === undefined || first === 0) return null;
  const length = Math.clz32(first) - 23; // 1 to 8 bytes
  if (at + length > bytes.length) return null;
  let value = first & (0xff >> length);
  let unknown = value === (0xff >> length);
  for (let i = 1; i < length; i += 1) {
    value = value * 256 + bytes[at + i];
    if (bytes[at + i] !== 0xff) unknown = false;
  }
  return { value, length, unknown };
}

/** A size as 8 bytes. */
function size8(value) {
  const out = new Uint8Array(8);
  out[0] = 0x01;
  let v = value;
  for (let i = 7; i >= 1; i -= 1) {
    out[i] = v % 256;
    v = Math.floor(v / 256);
  }
  return out;
}

const float64 = (value) => {
  const out = new Uint8Array(8);
  new DataView(out.buffer).setFloat64(0, value);
  return out;
};

/** The children of an element's data: [{ id, at, dataAt, size, end, unknown }]. */
function children(bytes, from, to) {
  const out = [];
  let p = from;
  while (p < to) {
    const id = readId(bytes, p);
    const size = id && readSize(bytes, p + id.length);
    if (!size) break;
    const dataAt = p + id.length + size.length;
    out.push({ id: id.id, at: p, dataAt, size, end: size.unknown ? to : dataAt + size.value });
    if (size.unknown) break;
    p = dataAt + size.value;
  }
  return out;
}

const concat = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};

/**
 * The WebM bytes with the Duration `ms` (milliseconds) in the Segment's Info; a Duration already there is
 * set to it. Anything that is not such a WebM comes back unchanged.
 */
export function withDuration(bytes, ms) {
  const top = children(bytes, 0, bytes.length);
  if (top[0]?.id !== EBML) return bytes;
  const segment = top.find((e) => e.id === SEGMENT);
  if (!segment) return bytes;
  const info = children(bytes, segment.dataAt, segment.end).find((e) => e.id === INFO || e.id === CLUSTER);
  if (!info || info.id !== INFO || info.size.unknown) return bytes;
  const fields = children(bytes, info.dataAt, info.end);
  const scaleField = fields.find((e) => e.id === TIMECODE_SCALE);
  let scale = 1e6;
  if (scaleField) {
    scale = 0;
    for (let i = scaleField.dataAt; i < scaleField.end; i += 1) scale = scale * 256 + bytes[i];
  }
  const value = (ms * 1e6) / (scale || 1e6);
  const existing = fields.find((e) => e.id === DURATION);
  if (existing && existing.size.value === 8) {
    const out = bytes.slice();
    out.set(float64(value), existing.dataAt);
    return out;
  }
  if (existing) return bytes; // a 4-byte float: leave it
  const added = concat(new Uint8Array([0x44, 0x89, 0x88]), float64(value));
  const content = concat(bytes.subarray(info.dataAt, info.end), added);
  const newInfo = concat(bytes.subarray(info.at, info.at + 4), size8(content.length), content);
  const out = concat(bytes.subarray(0, info.at), newInfo, bytes.subarray(info.end));
  if (!segment.size.unknown) {
    // the Segment grows by what the Info grew; its size is written again with 8 bytes
    const grown = segment.size.value + newInfo.length - (info.end - info.at);
    if (segment.size.length !== 8) return bytes; // cannot grow the size field in place
    out.set(size8(grown), segment.at + 4);
  }
  return out;
}

/** The Blob of a recording with its duration, for WebM; other types are returned as they are. */
export async function fixDuration(blob, ms) {
  if (!/webm/.test(blob.type)) return blob;
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return new Blob([withDuration(bytes, ms)], { type: blob.type });
}
