// Models exported from BrickLink Studio or LEGO Digital Designer through their LDraw export (#47).
// Their LDraw is close to the standard but has dialects: UTF-16 text, direct colours (0x2RRGGBB) and
// custom `!COLOUR` codes the LDraw library does not know, extra META lines (PE_TEX_*, GROUP, ...)
// that must not become the model's title, and commas as decimal separators from some converters.
// This module smooths those out before ldraw-io.js reads the text (line numbers stay the same), and
// says in plain words what it did. It never reads or writes Studio's own .io format (proprietary,
// encrypted): it recognises it only to explain how to export an LDraw file instead.

// Common LDraw colours (code, RGB) for mapping colours the library has no code for to the nearest one.
const COLOURS = [
  [0, 0x05131D], [1, 0x0055BF], [2, 0x237841], [3, 0x008F9B], [4, 0xC91A09], [5, 0xC870A0], [6, 0x583927],
  [7, 0x9BA19D], [8, 0x6D6E5C], [9, 0xB4D2E3], [10, 0x4B9F4A], [11, 0x55A5AF], [13, 0xFC97AC], [14, 0xF2CD37],
  [15, 0xFFFFFF], [17, 0xC2DAB8], [18, 0xFBE696], [19, 0xE4CD9E], [20, 0xC9CAE2], [22, 0x81007B], [25, 0xFE8A18],
  [26, 0x923978], [27, 0xBBE90B], [28, 0x958A73], [29, 0xE4ADC8], [30, 0xAC78BA], [31, 0xE1D5ED], [70, 0x582A12],
  [71, 0xA0A5A9], [72, 0x6C6E68], [73, 0x5A93DB], [74, 0x73DCA1], [78, 0xF6D7B3], [84, 0xCC702A], [85, 0x3F3691],
  [92, 0xBB805A], [191, 0xF8BB3D], [212, 0x9DC3F7], [232, 0x77C9D8], [272, 0x0A3463], [288, 0x184632], [320, 0x720E0F],
  [321, 0x078BC9], [322, 0x36AEBF], [323, 0xD3F2EA], [308, 0x352100], [378, 0xA0BCAC], [379, 0x6074A1],
];
const KNOWN = new Set(COLOURS.map(([code]) => code));

/** The code of the LDraw colour closest to an RGB value (0xRRGGBB). */
export function nearestColour(rgb) {
  let best = 15;
  let bestDistance = Infinity;
  for (const [code, value] of COLOURS) {
    const d = (((rgb >> 16) & 255) - ((value >> 16) & 255)) ** 2 + (((rgb >> 8) & 255) - ((value >> 8) & 255)) ** 2 + ((rgb & 255) - (value & 255)) ** 2;
    if (d < bestDistance) {
      bestDistance = d;
      best = code;
    }
  }
  return best;
}

/** Text from the bytes of a file: UTF-8, or UTF-16 with or without a byte order mark. */
export function decodeText(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b[0] === 0xFF && b[1] === 0xFE) return new TextDecoder('utf-16le').decode(b.subarray(2));
  if (b[0] === 0xFE && b[1] === 0xFF) return new TextDecoder('utf-16be').decode(b.subarray(2));
  if (b.length > 3 && b[1] === 0 && b[3] === 0 && b[0] !== 0) return new TextDecoder('utf-16le').decode(b);
  return new TextDecoder('utf-8').decode(b);
}

/** An explanation (plain words) when the file is a format Studbench does not read, else ''. */
export function refusedFormat(fileName, bytes) {
  const name = String(fileName);
  if (/\.io$/i.test(name)) {
    return `${name} is Studio's own format. Studbench never reads or writes it. In Studio choose File, Export As, LDraw (.ldr) and open that file here.`;
  }
  if (/\.(lxf|lxfml)$/i.test(name)) {
    return `${name} is LEGO Digital Designer's own format. Export it as LDraw (.ldr or .mpd) first, for example with an LXF to LDraw converter, and open that file here.`;
  }
  if (bytes[0] === 0x50 && bytes[1] === 0x4B && bytes[2] === 3 && bytes[3] === 4) {
    return `${name} is a compressed file (Studio's .io and Digital Designer's .lxf are). Studbench opens LDraw files: export one as .ldr or .mpd and open that.`;
  }
  return '';
}

const JUNK_META = /^0\s+(PE_TEX_\w+|BUFEXCHG|GROUP|ROTATION)\b/i;

function sourceOf(lines, sawStudio) {
  if (sawStudio) return 'BrickLink Studio';
  for (const line of lines.slice(0, 40)) {
    if (!/^\s*0\s/.test(line)) continue;
    if (/(generated|exported|created|made|written)\b.*\b(by|with|from|in)\b.*\bstudio\b/i.test(line) || /^\s*0\s+(\/\/\s*)?bricklink studio/i.test(line)) return 'BrickLink Studio';
    if (/(generated|exported|created|made|written|converted)\b.*(digital designer|\bldd\b|\blxf)/i.test(line) || /^\s*0\s+(\/\/\s*)?lego digital designer/i.test(line)) return 'LEGO Digital Designer';
  }
  return '';
}

/**
 * Smooths the dialect of an export. Returns { text, source, notes }: `source` is 'BrickLink Studio',
 * 'LEGO Digital Designer' or '' (unknown), `notes` are plain sentences about what was changed.
 * Line numbers do not change, so reports still point at the right line of the file.
 */
export function normaliseDialect(text) {
  const lines = String(text ?? '').replace(/^\u{FEFF}/u, '').split(/\r\n|\r|\n/);
  const custom = new Map();
  for (const line of lines) {
    const m = /^\s*0\s+!COLOUR\s+.*?\bCODE\s+(\d+)\s+VALUE\s+#?([0-9a-f]{6})/i.exec(line);
    if (m) custom.set(Number(m[1]), parseInt(m[2], 16));
  }
  let recoloured = 0;
  let commas = 0;
  let sawStudio = false;
  const out = lines.map((line) => {
    const t = line.trim();
    if (JUNK_META.test(t)) {
      sawStudio ||= /^0\s+PE_TEX/i.test(t);
      return `0 // ${t.slice(1).trim()}`;
    }
    if (!/^1\s/.test(t)) return line;
    let fixed = t;
    if (/\d,\d/.test(fixed)) {
      fixed = fixed.replace(/(\d),(\d)/g, '$1.$2');
      commas += 1;
    }
    const f = fixed.split(/\s+/);
    let rgb = -1;
    if (/^0x2[0-9a-f]{6}$/i.test(f[1])) rgb = parseInt(f[1].slice(3), 16);
    else if (/^#[0-9a-f]{6}$/i.test(f[1])) rgb = parseInt(f[1].slice(1), 16);
    else if (custom.has(Number(f[1])) && !KNOWN.has(Number(f[1]))) rgb = custom.get(Number(f[1]));
    if (rgb >= 0) {
      f[1] = String(nearestColour(rgb));
      recoloured += 1;
    }
    return rgb >= 0 || fixed !== t ? f.join(' ') : line;
  });
  const source = sourceOf(lines, sawStudio);
  const notes = [];
  if (source) notes.push(`Read as an LDraw export from ${source}.`);
  if (recoloured) notes.push(`${recoloured} ${recoloured === 1 ? 'part has a colour' : 'parts have colours'} that LDraw has no code for; ${recoloured === 1 ? 'it was' : 'they were'} given the nearest LDraw colour.`);
  if (commas) notes.push(`${commas} ${commas === 1 ? 'line wrote' : 'lines wrote'} numbers with a comma as the decimal sign; they were read as decimal points.`);
  return { text: out.join('\n'), source, notes };
}
