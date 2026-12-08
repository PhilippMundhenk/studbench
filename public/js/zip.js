// A small ZIP reader for the parts library's complete.zip: reads the central directory once, then
// unpacks single entries on demand with the browser's DecompressionStream. Works on any Blob (a
// File from the picker, or a Blob kept in IndexedDB), so the 140 MB archive is never read whole.
// Stored and deflated entries; no ZIP64, no encryption (complete.zip uses neither).

const END = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
const decoder = new TextDecoder();

export class ZipError extends Error {}

const u16 = (b, i) => b[i] | (b[i + 1] << 8);
const u32 = (b, i) => (u16(b, i) | (u16(b, i + 2) << 16)) >>> 0;

async function bytes(blob, start, end) {
  return new Uint8Array(await blob.slice(start, end).arrayBuffer());
}

/** Map of entry name → { name, method, compressedSize, size, offset }; folders are left out. */
export async function readZipIndex(blob) {
  const tailStart = Math.max(0, blob.size - 65557); // end record (22) + the longest comment
  const tail = await bytes(blob, tailStart, blob.size);
  let at = -1;
  for (let i = tail.length - 22; i >= 0; i -= 1) {
    if (u32(tail, i) === END) {
      at = i;
      break;
    }
  }
  if (at < 0) throw new ZipError('This is not a ZIP file.');
  const count = u16(tail, at + 10);
  const size = u32(tail, at + 12);
  const offset = u32(tail, at + 16);
  if (count === 0xffff || offset === 0xffffffff) throw new ZipError('This ZIP file is too large (ZIP64), which Studbench cannot read.');
  if (offset + size > tailStart + at) throw new ZipError('The ZIP file is cut off. Download it again.');
  const dir = await bytes(blob, offset, offset + size);
  const entries = new Map();
  let p = 0;
  for (let n = 0; n < count; n += 1) {
    if (p + 46 > dir.length || u32(dir, p) !== CENTRAL) throw new ZipError('The ZIP file is damaged. Download it again.');
    const nameLength = u16(dir, p + 28);
    const name = decoder.decode(dir.subarray(p + 46, p + 46 + nameLength));
    if (!name.endsWith('/')) {
      entries.set(name, {
        name,
        method: u16(dir, p + 10),
        compressedSize: u32(dir, p + 20),
        size: u32(dir, p + 24),
        offset: u32(dir, p + 42),
      });
    }
    p += 46 + nameLength + u16(dir, p + 30) + u16(dir, p + 32);
  }
  return entries;
}

/** The unpacked bytes of one entry. */
export async function readEntry(blob, entry) {
  const head = await bytes(blob, entry.offset, entry.offset + 30);
  if (head.length < 30 || u32(head, 0) !== LOCAL) throw new ZipError(`${entry.name} is damaged in the ZIP file. Download it again.`);
  const start = entry.offset + 30 + u16(head, 26) + u16(head, 28);
  const data = blob.slice(start, start + entry.compressedSize);
  if (entry.method === 0) return new Uint8Array(await data.arrayBuffer());
  if (entry.method !== 8) throw new ZipError(`${entry.name} uses a compression Studbench cannot read (method ${entry.method}).`);
  try {
    const stream = data.stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    throw new ZipError(`${entry.name} could not be unpacked. The ZIP file is damaged; download it again.`);
  }
}

/** One entry as text (LDraw files are UTF-8 or plain ASCII). */
export async function readText(blob, entry) {
  return decoder.decode(await readEntry(blob, entry));
}
