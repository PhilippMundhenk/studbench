// The baseplate of a model (#96): its size in studs, its LDraw colour, or none. Pure, tested in node.
// It belongs to the model: saved in .ldr/.mpd files as `0 !STUDBENCH BASEPLATE <w> <d> <colour>` (or
// `0 !STUDBENCH BASEPLATE NONE <w> <d> <colour>`, keeping the size and colour for when it comes back),
// with the default for new models from config.json (`baseplate`, `baseplateColour`). The generated plate is
// never a part: not in the parts list, exports, instructions or pictures.

import { t } from './i18n.js';

export const MIN = 8;
export const MAX = 64;
export const DEFAULT = Object.freeze({ width: 32, depth: 32, colour: 71, none: false });
/** Sizes offered as buttons (kids mode shows only these). */
export const PRESETS = Object.freeze([[16, 16], [32, 32], [48, 48], [16, 32]]);
/** Real LDraw baseplates that can be placed as a normal part instead. */
export const LDRAW_PLATES = Object.freeze([
  { part: '3811.dat', name: 'Baseplate 32 x 32' },
  { part: '3857.dat', name: 'Baseplate 16 x 32' },
  { part: '4186.dat', name: 'Baseplate 50 x 50' },
]);

/** A size in studs: a whole, even number (so studs stay on the 20 LDU grid) between MIN and MAX. */
export function studs(value, fallback = DEFAULT.width) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(MAX, Math.max(MIN, n + (n % 2)));
}

/** A checked baseplate from loose fields. */
export function normalize(fields = {}, base = DEFAULT) {
  const colour = Number(fields.colour);
  return {
    width: studs(fields.width ?? base.width, base.width),
    depth: studs(fields.depth ?? base.depth, base.depth),
    colour: Number.isInteger(colour) && colour >= 0 ? colour : base.colour,
    none: fields.none === undefined ? !!base.none : !!fields.none,
  };
}

/** The default for new models from config.json: `baseplate` "32x32" or "none", `baseplateColour` a code. */
export function fromConfig(config = {}) {
  const text = String(config.baseplate ?? '').trim().toLowerCase();
  const size = /^(\d+)\s*x\s*(\d+)$/.exec(text);
  return normalize({
    width: size ? size[1] : undefined,
    depth: size ? size[2] : undefined,
    colour: config.baseplateColour,
    none: text === 'none',
  });
}

/** The LDraw meta line of a baseplate. */
export function metaLine(plate) {
  const p = normalize(plate);
  return `0 !STUDBENCH BASEPLATE ${p.none ? 'NONE ' : ''}${p.width} ${p.depth} ${p.colour}`;
}

/** The baseplate of a meta line, or null when the line is not one. */
export function readMeta(line) {
  const m = /^0\s+!STUDBENCH\s+BASEPLATE\s+(NONE\s+)?(\d+)\s+(\d+)\s+(\d+)\s*$/i.exec(String(line).trim());
  return m ? normalize({ none: !!m[1], width: m[2], depth: m[3], colour: m[4] }) : null;
}

/** Half the plate in LDU along X and Z. */
export const halfSize = (plate) => ({ x: (plate.width * 20) / 2, z: (plate.depth * 20) / 2 });

/** The ids of the parts whose box (from boxOf(part), or null when not known) is not on the plate. */
export function partsOutside(parts, boxOf, plate) {
  if (plate.none) return [];
  const half = halfSize(plate);
  return parts.filter((p) => {
    const box = boxOf(p);
    return box && (box.min.x < -half.x - 0.5 || box.max.x > half.x + 0.5 || box.min.z < -half.z - 0.5 || box.max.z > half.z + 0.5);
  }).map((p) => p.id);
}

/** Words for a plate: "32 x 32 studs" or "no baseplate". */
export const describe = (plate) => (plate.none ? t('baseplate.none') : t('baseplate.size', { width: plate.width, depth: plate.depth }));
